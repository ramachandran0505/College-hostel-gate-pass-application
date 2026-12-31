import { ERROR_CODES } from '@chgps/shared';
import mongoose, { type ClientSession, Types } from 'mongoose';
import { AppError } from '../middleware/errorHandler';
import {
  BlockModel,
  HostelModel,
  RoomModel,
  StudentAllocationModel,
  UserModel,
  WardenAssignmentModel,
  type IStudentAllocation,
  type IWardenAssignment,
} from '../models';
import { runInTransaction } from '../utils/dbTransaction';
import { recordAuditEvent } from './audit.service';

export interface AllocationInput {
  studentId: string;
  hostelId: string;
  blockId: string;
  roomId: string;
  actorId: string;
  actorRole: string;
  requireReplicaSet?: boolean;
}

export interface HostelOccupancySummary {
  hostelId: string;
  totalCapacity: number;
  occupiedBeds: number;
  availableBeds: number;
  activeRooms: number;
}

function assertObjectId(id: string, label: string): Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(400, ERROR_CODES.INVALID_OBJECT_ID, `Invalid ${label} identifier`);
  }
  return new Types.ObjectId(id);
}

async function hasOutsidePassForStudent(
  studentId: Types.ObjectId,
  session: ClientSession | null,
): Promise<boolean> {
  const gatePassModel = mongoose.models.GatePass;
  if (!gatePassModel) {
    return false;
  }
  const existingOutside = await gatePassModel
    .findOne({ studentId, status: { $in: ['CHECKED_OUT', 'OVERDUE'] } })
    .select('_id')
    .session(session)
    .lean();
  return Boolean(existingOutside);
}

async function validateHierarchyAndStudent(input: AllocationInput, session: ClientSession | null) {
  const studentOid = assertObjectId(input.studentId, 'studentId');
  const hostelOid = assertObjectId(input.hostelId, 'hostelId');
  const blockOid = assertObjectId(input.blockId, 'blockId');
  const roomOid = assertObjectId(input.roomId, 'roomId');

  const student = await UserModel.findById(studentOid).session(session);
  const hostel = await HostelModel.findById(hostelOid).session(session);
  const block = await BlockModel.findById(blockOid).session(session);
  const room = await RoomModel.findById(roomOid).session(session);

  if (!student || student.role !== 'STUDENT' || student.status !== 'ACTIVE') {
    throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Active STUDENT account not found');
  }
  if (!hostel || !hostel.isActive) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Active hostel not found');
  }
  if (!block || !block.isActive || !block.hostelId.equals(hostel._id)) {
    throw new AppError(
      422,
      ERROR_CODES.VALIDATION_ERROR,
      'Active block does not belong to target hostel',
    );
  }
  if (
    !room ||
    !room.isActive ||
    !room.blockId.equals(block._id) ||
    !room.hostelId.equals(hostel._id)
  ) {
    throw new AppError(
      422,
      ERROR_CODES.VALIDATION_ERROR,
      'Active room does not belong to target block/hostel',
    );
  }

  return { student, hostel, block, room };
}

export async function allocateStudent(input: AllocationInput): Promise<IStudentAllocation> {
  return runInTransaction(
    async (session) => {
      const { student, hostel, block, room } = await validateHierarchyAndStudent(input, session);

      const existing = await StudentAllocationModel.findOne({
        studentId: student._id,
        isActive: true,
      }).session(session);
      if (existing) {
        throw new AppError(
          409,
          ERROR_CODES.CONFLICT,
          'Student already has an active room allocation',
        );
      }

      const incrementedRoom = await RoomModel.findOneAndUpdate(
        {
          _id: room._id,
          isActive: true,
          $expr: { $lt: ['$currentOccupancy', '$capacity'] },
        },
        { $inc: { currentOccupancy: 1 } },
        { returnDocument: 'after', session },
      );

      if (!incrementedRoom) {
        throw new AppError(
          409,
          ERROR_CODES.ROOM_CAPACITY_EXCEEDED,
          'Target room has reached maximum bed capacity',
        );
      }

      const [allocation] = await StudentAllocationModel.create(
        [
          {
            studentId: student._id,
            hostelId: hostel._id,
            blockId: block._id,
            roomId: room._id,
            studentRollNumber: student.institutionalId,
            hostelCode: hostel.code,
            blockCode: block.code,
            roomNumber: room.roomNumber,
            isActive: true,
            allocatedAt: new Date(),
            allocatedBy: assertObjectId(input.actorId, 'actorId'),
          },
        ],
        { session },
      );

      if (!allocation) {
        throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'Failed to create allocation');
      }

      await recordAuditEvent({
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: 'ALLOCATION_CHANGED',
        entityType: 'StudentAllocation',
        entityId: String(allocation._id),
        hostelId: hostel._id,
        metadata: {
          studentId: String(student._id),
          roomId: String(room._id),
          hostelCode: hostel.code,
          roomNumber: room.roomNumber,
        },
        session,
      });

      return allocation;
    },
    { requireReplicaSet: input.requireReplicaSet ?? true },
  );
}

export async function reassignStudent(
  input: AllocationInput & { isStudentCurrentlyOutside?: boolean },
): Promise<IStudentAllocation> {
  if (input.isStudentCurrentlyOutside) {
    throw new AppError(
      409,
      ERROR_CODES.STUDENT_CURRENTLY_OUTSIDE,
      'Cannot reassign student room while student is CHECKED_OUT or OVERDUE',
    );
  }

  return runInTransaction(
    async (session) => {
      const { student, hostel, block, room } = await validateHierarchyAndStudent(input, session);
      const actorOid = assertObjectId(input.actorId, 'actorId');

      if (await hasOutsidePassForStudent(student._id, session)) {
        throw new AppError(
          409,
          ERROR_CODES.STUDENT_CURRENTLY_OUTSIDE,
          'Cannot reassign student room while student is CHECKED_OUT or OVERDUE',
        );
      }

      const currentAllocation = await StudentAllocationModel.findOneAndUpdate(
        { studentId: student._id, isActive: true },
        {
          $set: {
            isActive: false,
            releasedAt: new Date(),
            releasedBy: actorOid,
          },
        },
        { returnDocument: 'before', session },
      );

      if (currentAllocation) {
        if (currentAllocation.roomId.equals(room._id)) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            'Student is already allocated to the target room',
          );
        }

        const decremented = await RoomModel.findOneAndUpdate(
          { _id: currentAllocation.roomId, currentOccupancy: { $gt: 0 } },
          { $inc: { currentOccupancy: -1 } },
          { returnDocument: 'after', session },
        );
        if (!decremented) {
          throw new AppError(
            409,
            ERROR_CODES.CONFLICT,
            'Previous room occupancy invariant failed during reassignment',
          );
        }
      }

      const incrementedNewRoom = await RoomModel.findOneAndUpdate(
        {
          _id: room._id,
          isActive: true,
          $expr: { $lt: ['$currentOccupancy', '$capacity'] },
        },
        { $inc: { currentOccupancy: 1 } },
        { returnDocument: 'after', session },
      );

      if (!incrementedNewRoom) {
        throw new AppError(
          409,
          ERROR_CODES.ROOM_CAPACITY_EXCEEDED,
          'Target room has reached maximum bed capacity',
        );
      }

      const [nextAllocation] = await StudentAllocationModel.create(
        [
          {
            studentId: student._id,
            hostelId: hostel._id,
            blockId: block._id,
            roomId: room._id,
            studentRollNumber: student.institutionalId,
            hostelCode: hostel.code,
            blockCode: block.code,
            roomNumber: room.roomNumber,
            isActive: true,
            allocatedAt: new Date(),
            allocatedBy: actorOid,
          },
        ],
        { session },
      );

      if (!nextAllocation) {
        throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'Failed to create new allocation');
      }

      await recordAuditEvent({
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: 'ALLOCATION_REASSIGNED',
        entityType: 'StudentAllocation',
        entityId: String(nextAllocation._id),
        hostelId: hostel._id,
        metadata: {
          studentId: String(student._id),
          previousAllocationId: currentAllocation ? String(currentAllocation._id) : null,
          newRoomId: String(room._id),
        },
        session,
      });

      return nextAllocation;
    },
    { requireReplicaSet: input.requireReplicaSet ?? true },
  );
}

export async function releaseStudentAllocation(input: {
  allocationId: string;
  actorId: string;
  actorRole: string;
  requireReplicaSet?: boolean;
}): Promise<IStudentAllocation> {
  return runInTransaction(
    async (session) => {
      const allocationOid = assertObjectId(input.allocationId, 'allocationId');
      const actorOid = assertObjectId(input.actorId, 'actorId');

      const current = await StudentAllocationModel.findById(allocationOid).session(session);
      if (!current) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Student allocation not found');
      }
      if (!current.isActive) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Student allocation is already released');
      }

      if (await hasOutsidePassForStudent(current.studentId, session)) {
        throw new AppError(
          409,
          ERROR_CODES.STUDENT_CURRENTLY_OUTSIDE,
          'Cannot release allocation while student is CHECKED_OUT or OVERDUE',
        );
      }

      const released = await StudentAllocationModel.findOneAndUpdate(
        { _id: current._id, isActive: true },
        {
          $set: {
            isActive: false,
            releasedAt: new Date(),
            releasedBy: actorOid,
          },
        },
        { returnDocument: 'after', session },
      );

      if (!released) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Student allocation is already released');
      }

      const decremented = await RoomModel.findOneAndUpdate(
        { _id: current.roomId, currentOccupancy: { $gt: 0 } },
        { $inc: { currentOccupancy: -1 } },
        { returnDocument: 'after', session },
      );
      if (!decremented) {
        throw new AppError(
          409,
          ERROR_CODES.CONFLICT,
          'Room occupancy invariant failed during allocation release',
        );
      }

      await recordAuditEvent({
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: 'ALLOCATION_RELEASED',
        entityType: 'StudentAllocation',
        entityId: String(released._id),
        hostelId: released.hostelId,
        metadata: {
          studentId: String(released.studentId),
          roomId: String(released.roomId),
        },
        session,
      });

      return released;
    },
    { requireReplicaSet: input.requireReplicaSet ?? true },
  );
}

export async function assignWardenToHostel(input: {
  wardenId: string;
  hostelId: string;
  isPrimary?: boolean;
  actorId: string;
  actorRole: string;
  requireReplicaSet?: boolean;
}): Promise<IWardenAssignment> {
  return runInTransaction(
    async (session) => {
      const wardenOid = assertObjectId(input.wardenId, 'wardenId');
      const hostelOid = assertObjectId(input.hostelId, 'hostelId');
      const actorOid = assertObjectId(input.actorId, 'actorId');

      const warden = await UserModel.findById(wardenOid).session(session);
      const hostel = await HostelModel.findById(hostelOid).session(session);

      if (!warden || warden.role !== 'WARDEN' || warden.status !== 'ACTIVE') {
        throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Active WARDEN user not found');
      }
      if (!hostel || !hostel.isActive) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Active hostel not found');
      }

      const [assignment] = await WardenAssignmentModel.create(
        [
          {
            wardenId: warden._id,
            hostelId: hostel._id,
            hostelCode: hostel.code,
            isPrimary: Boolean(input.isPrimary),
            isActive: true,
            assignedAt: new Date(),
            assignedBy: actorOid,
          },
        ],
        { session },
      );

      if (!assignment) {
        throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'Failed to create warden assignment');
      }

      await recordAuditEvent({
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: 'WARDEN_ASSIGNED',
        entityType: 'WardenAssignment',
        entityId: String(assignment._id),
        hostelId: hostel._id,
        metadata: {
          wardenId: String(warden._id),
          hostelCode: hostel.code,
          isPrimary: Boolean(input.isPrimary),
        },
        session,
      });

      return assignment;
    },
    { requireReplicaSet: input.requireReplicaSet ?? true },
  );
}

export async function unassignWardenFromHostel(input: {
  assignmentId: string;
  actorId: string;
  actorRole: string;
  requireReplicaSet?: boolean;
}): Promise<IWardenAssignment> {
  return runInTransaction(
    async (session) => {
      const assignmentOid = assertObjectId(input.assignmentId, 'assignmentId');
      const actorOid = assertObjectId(input.actorId, 'actorId');

      const existing = await WardenAssignmentModel.findById(assignmentOid).session(session);
      if (!existing) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Warden assignment not found');
      }
      if (!existing.isActive) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Warden assignment is already inactive');
      }

      const updated = await WardenAssignmentModel.findOneAndUpdate(
        { _id: existing._id, isActive: true },
        {
          $set: {
            isActive: false,
            releasedAt: new Date(),
            releasedBy: actorOid,
          },
        },
        { returnDocument: 'after', session },
      );

      if (!updated) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Warden assignment is already inactive');
      }

      await recordAuditEvent({
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: 'WARDEN_UNASSIGNED',
        entityType: 'WardenAssignment',
        entityId: String(updated._id),
        hostelId: updated.hostelId,
        metadata: {
          wardenId: String(updated.wardenId),
          hostelCode: updated.hostelCode,
        },
        session,
      });

      return updated;
    },
    { requireReplicaSet: input.requireReplicaSet ?? true },
  );
}

export async function updateRoomCapacity(roomId: string, nextCapacity: number) {
  const roomOid = assertObjectId(roomId, 'roomId');
  const updated = await RoomModel.findOneAndUpdate(
    {
      _id: roomOid,
      currentOccupancy: { $lte: nextCapacity },
    },
    { $set: { capacity: nextCapacity } },
    { returnDocument: 'after', runValidators: true },
  );

  if (!updated) {
    const existing = await RoomModel.findById(roomOid);
    if (!existing) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Room not found');
    }
    throw new AppError(
      422,
      ERROR_CODES.VALIDATION_ERROR,
      'Room capacity cannot be less than currentOccupancy',
    );
  }
  return updated;
}

export async function deactivateRoom(roomId: string) {
  const roomOid = assertObjectId(roomId, 'roomId');
  const updated = await RoomModel.findOneAndUpdate(
    { _id: roomOid, currentOccupancy: 0 },
    { $set: { isActive: false, deactivatedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!updated) {
    const existing = await RoomModel.findById(roomOid);
    if (!existing) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Room not found');
    }
    throw new AppError(
      409,
      ERROR_CODES.DEACTIVATION_BLOCKED,
      'Cannot deactivate a room with active occupancy',
    );
  }
  return updated;
}

export async function computeHostelOccupancy(hostelId: string): Promise<HostelOccupancySummary> {
  const hostelOid = assertObjectId(hostelId, 'hostelId');
  const [agg] = await RoomModel.aggregate<{
    totalCapacity: number;
    occupiedBeds: number;
    activeRooms: number;
  }>([
    { $match: { hostelId: hostelOid, isActive: true } },
    {
      $group: {
        _id: null,
        totalCapacity: { $sum: '$capacity' },
        occupiedBeds: { $sum: '$currentOccupancy' },
        activeRooms: { $sum: 1 },
      },
    },
  ]);

  const totalCapacity = agg?.totalCapacity ?? 0;
  const occupiedBeds = agg?.occupiedBeds ?? 0;
  return {
    hostelId,
    totalCapacity,
    occupiedBeds,
    availableBeds: Math.max(0, totalCapacity - occupiedBeds),
    activeRooms: agg?.activeRooms ?? 0,
  };
}
