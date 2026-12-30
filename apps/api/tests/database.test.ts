import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { bootstrapInitialAdmin } from '../src/cli/bootstrapAdmin';
import { runSyntheticSeed } from '../src/cli/seedDev';
import {
  AuditLogModel,
  BlockModel,
  HostelModel,
  RoomModel,
  StudentAllocationModel,
  UserModel,
} from '../src/models';
import {
  allocateStudent,
  computeHostelOccupancy,
  deactivateRoom,
  reassignStudent,
  updateRoomCapacity,
} from '../src/services/allocation.service';
import {
  recordAuditEvent,
  replayAuditFallbackJournal,
  sanitizeAuditMetadata,
} from '../src/services/audit.service';
import {
  assertSafeTestDatabaseUri,
  isReplicaSetConnected,
  runInTransaction,
} from '../src/utils/dbTransaction';
import { hashPassword } from '../src/utils/password';
import { clearTestCollections, connectIsolatedTestDb, disconnectIsolatedTestDb } from './setup';

describe('CHGPS Phase 2 Database Integrity, Transactions & Audit Recovery', () => {
  const testPassword = 'SyntheticTestPass123!';

  beforeAll(async () => {
    await connectIsolatedTestDb();
  });

  beforeEach(async () => {
    await clearTestCollections();
  });

  afterAll(async () => {
    await clearTestCollections();
    await disconnectIsolatedTestDb();
  });

  it('refuses non-test database URIs in test safety guard', () => {
    expect(() => assertSafeTestDatabaseUri('mongodb://127.0.0.1:27017/chgps_dev')).toThrow();
    expect(() => assertSafeTestDatabaseUri('mongodb://127.0.0.1:27017/chgps_prod')).toThrow();
    expect(() => assertSafeTestDatabaseUri('mongodb://127.0.0.1:27017/chgps_test')).not.toThrow();
  });

  it('enforces uniqueness indexes, schema validation, and idempotent bootstrap/seed', async () => {
    const firstBoot = await bootstrapInitialAdmin({
      fullName: 'Initial Admin',
      email: 'boot.admin@example.edu',
      institutionalId: 'BOOT_ADM_01',
      phone: '+919000000000',
      password: 'BootstrapStrongPassword1',
    });
    expect(firstBoot.created).toBe(true);

    const secondBoot = await bootstrapInitialAdmin({
      fullName: 'Duplicate Admin',
      email: 'boot2.admin@example.edu',
      institutionalId: 'BOOT_ADM_02',
      phone: '+919000000010',
      password: 'BootstrapStrongPassword2',
    });
    expect(secondBoot.created).toBe(false);
    expect(secondBoot.adminId).toBe(firstBoot.adminId);

    const seed1 = await runSyntheticSeed(testPassword);
    const seed2 = await runSyntheticSeed(testPassword);
    expect(seed2.hostelId).toBe(seed1.hostelId);
    expect(seed2.users.studentId).toBe(seed1.users.studentId);

    // Duplicate unique email / institutionalId rejected by MongoDB index
    await expect(
      UserModel.create({
        role: 'STUDENT',
        fullName: 'Dup Student',
        email: 'student.synthetic@example.edu',
        institutionalId: 'SYN_STU_DUP',
        phone: '+919000000055',
        emergencyContactName: 'Guardian',
        emergencyContactPhone: '+919000000056',
        passwordHash: await hashPassword(testPassword),
      }),
    ).rejects.toThrow();

    // Room occupancy cannot exceed capacity at Mongoose schema validation level
    await expect(
      RoomModel.create({
        hostelId: seed1.hostelId,
        blockId: seed1.blockId,
        roomNumber: '999',
        floor: 2,
        capacity: 1,
        currentOccupancy: 2,
      }),
    ).rejects.toThrow('currentOccupancy cannot exceed capacity');
  });

  it('prevents concurrent over-allocation beyond room capacity and preserves historical snapshots', async () => {
    const seeded = await runSyntheticSeed(testPassword);
    const singleBedRoom = await RoomModel.create({
      hostelId: seeded.hostelId,
      blockId: seeded.blockId,
      roomNumber: '103',
      floor: 1,
      capacity: 1,
      currentOccupancy: 0,
      isActive: true,
    });

    const pwHash = await hashPassword(testPassword);
    const [stuA, stuB] = await Promise.all([
      UserModel.create({
        role: 'STUDENT',
        fullName: 'Student A',
        email: 'stua@example.edu',
        institutionalId: 'SYN_STU_A',
        phone: '+919000000101',
        emergencyContactName: 'Parent A',
        emergencyContactPhone: '+919000000201',
        passwordHash: pwHash,
      }),
      UserModel.create({
        role: 'STUDENT',
        fullName: 'Student B',
        email: 'stub@example.edu',
        institutionalId: 'SYN_STU_B',
        phone: '+919000000102',
        emergencyContactName: 'Parent B',
        emergencyContactPhone: '+919000000202',
        passwordHash: pwHash,
      }),
    ]);

    const race = await Promise.allSettled([
      allocateStudent({
        studentId: String(stuA._id),
        hostelId: seeded.hostelId,
        blockId: seeded.blockId,
        roomId: String(singleBedRoom._id),
        actorId: seeded.users.adminId,
        actorRole: 'ADMIN',
      }),
      allocateStudent({
        studentId: String(stuB._id),
        hostelId: seeded.hostelId,
        blockId: seeded.blockId,
        roomId: String(singleBedRoom._id),
        actorId: seeded.users.adminId,
        actorRole: 'ADMIN',
      }),
    ]);

    const fulfilled = race.filter((r) => r.status === 'fulfilled');
    const rejected = race.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const refreshedRoom = await RoomModel.findById(singleBedRoom._id);
    expect(refreshedRoom?.currentOccupancy).toBe(1);

    // Occupied room cannot lower capacity below occupancy or be deactivated
    await expect(updateRoomCapacity(String(singleBedRoom._id), 0)).rejects.toThrow();
    await expect(deactivateRoom(String(singleBedRoom._id))).rejects.toThrow(
      'Cannot deactivate a room with active occupancy',
    );

    // Reassignment blocked when student is outside
    await expect(
      reassignStudent({
        studentId: seeded.users.studentId,
        hostelId: seeded.hostelId,
        blockId: seeded.blockId,
        roomId: seeded.secondaryRoomId,
        actorId: seeded.users.adminId,
        actorRole: 'ADMIN',
        isStudentCurrentlyOutside: true,
      }),
    ).rejects.toThrow('CHECKED_OUT or OVERDUE');

    // Valid reassignment preserves historical allocation snapshot and updates occupancies
    const nextAlloc = await reassignStudent({
      studentId: seeded.users.studentId,
      hostelId: seeded.hostelId,
      blockId: seeded.blockId,
      roomId: seeded.secondaryRoomId,
      actorId: seeded.users.adminId,
      actorRole: 'ADMIN',
      isStudentCurrentlyOutside: false,
    });
    expect(nextAlloc.roomNumber).toBe('102');

    const history = await StudentAllocationModel.find({
      studentId: seeded.users.studentId,
    }).sort({ allocatedAt: 1 });
    expect(history).toHaveLength(2);
    expect(history[0]?.isActive).toBe(false);
    expect(history[0]?.releasedAt).toBeInstanceOf(Date);
    expect(history[0]?.roomNumber).toBe('101');
    expect(history[1]?.isActive).toBe(true);
    expect(history[1]?.roomNumber).toBe('102');

    const occupancy = await computeHostelOccupancy(seeded.hostelId);
    expect(occupancy.totalCapacity).toBe(5);
    expect(occupancy.occupiedBeds).toBe(2);
    expect(occupancy.availableBeds).toBe(3);
  });

  it('rolls back multi-document writes atomically on isolated Replica Set transaction failure', async () => {
    const hasRs = await isReplicaSetConnected();
    if (!hasRs) {
      throw new Error(
        'Replica set is required to verify multi-document ACID rollback in Phase 2 tests',
      );
    }

    const seeded = await runSyntheticSeed(testPassword);
    const beforeRoom101 = await RoomModel.findById(seeded.roomId);
    const beforeRoom102 = await RoomModel.findById(seeded.secondaryRoomId);
    expect(beforeRoom101?.currentOccupancy).toBe(1);
    expect(beforeRoom102?.currentOccupancy).toBe(0);

    await expect(
      runInTransaction(
        async (session) => {
          await RoomModel.updateOne(
            { _id: seeded.roomId },
            { $inc: { currentOccupancy: -1 } },
            { session },
          );
          await RoomModel.updateOne(
            { _id: seeded.secondaryRoomId },
            { $inc: { currentOccupancy: 1 } },
            { session },
          );
          await AuditLogModel.create(
            [
              {
                actorId: seeded.users.adminId,
                actorRole: 'ADMIN',
                action: 'ALLOCATION_REASSIGNED',
                entityType: 'StudentAllocation',
                entityId: 'simulated-fail',
                metadata: {},
              },
            ],
            { session },
          );
          throw new Error('Simulated mid-transaction crash');
        },
        { requireReplicaSet: true },
      ),
    ).rejects.toThrow('Simulated mid-transaction crash');

    const afterRoom101 = await RoomModel.findById(seeded.roomId);
    const afterRoom102 = await RoomModel.findById(seeded.secondaryRoomId);
    const abortedAudit = await AuditLogModel.findOne({ entityId: 'simulated-fail' });

    expect(afterRoom101?.currentOccupancy).toBe(1);
    expect(afterRoom102?.currentOccupancy).toBe(0);
    expect(abortedAudit).toBeNull();
  });

  it('recovers failed AuditLog writes via durable fallback journal and enforces append-only AuditLog', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chgps-audit-'));
    const journalPath = path.join(tmpDir, 'audit-recovery.jsonl');

    expect(
      sanitizeAuditMetadata({
        password: 'secret',
        refreshToken: 'tok',
        safeKey: 'ok',
      }),
    ).toEqual({
      password: '[REDACTED]',
      refreshToken: '[REDACTED]',
      safeKey: 'ok',
    });

    const createSpy = jest
      .spyOn(AuditLogModel, 'create')
      .mockRejectedValueOnce(new Error('Transient DB write failure'))
      .mockRejectedValueOnce(new Error('Transient DB write failure'))
      .mockRejectedValueOnce(new Error('Transient DB write failure'));

    const writeRes = await recordAuditEvent({
      actorRole: 'ADMIN',
      action: 'RULE_UPDATED',
      entityType: 'GatePassRule',
      entityId: 'global-rule',
      metadata: { maxOutingHours: 12, password: 'should-redact-in-journal' },
      fallbackPath: journalPath,
    });

    createSpy.mockRestore();

    expect(writeRes.persisted).toBe(false);
    expect(writeRes.recoveredViaJournal).toBe(true);

    const journalContents = await fs.readFile(journalPath, 'utf8');
    expect(journalContents).toContain('[REDACTED]');
    expect(journalContents).not.toContain('should-redact-in-journal');

    const replay = await replayAuditFallbackJournal(journalPath);
    expect(replay).toEqual({ replayed: 1, remaining: 0 });

    const recoveredRow = await AuditLogModel.findOne({
      action: 'RULE_UPDATED',
      entityId: 'global-rule',
    });
    expect(recoveredRow).not.toBeNull();

    // Append-only enforcement
    await expect(
      AuditLogModel.updateOne({ _id: recoveredRow!._id }, { $set: { entityId: 'tampered' } }),
    ).rejects.toThrow('append-only');
    await expect(AuditLogModel.deleteOne({ _id: recoveredRow!._id })).rejects.toThrow(
      'append-only',
    );

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('validates block/hostel referential checks on allocation', async () => {
    const seeded = await runSyntheticSeed(testPassword);
    const otherHostel = await HostelModel.findById(seeded.secondaryHostelId);
    const blockInPrimary = await BlockModel.findById(seeded.blockId);
    expect(otherHostel).not.toBeNull();
    expect(blockInPrimary).not.toBeNull();

    await expect(
      allocateStudent({
        studentId: seeded.users.guardId,
        hostelId: seeded.hostelId,
        blockId: seeded.blockId,
        roomId: seeded.secondaryRoomId,
        actorId: seeded.users.adminId,
        actorRole: 'ADMIN',
      }),
    ).rejects.toThrow('Active STUDENT account not found');
  });
});
