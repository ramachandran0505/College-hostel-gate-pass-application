import crypto from 'crypto';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { env } from '../config/env';
import {
  BlockModel,
  GatePassRuleModel,
  HostelModel,
  RoomModel,
  StudentAllocationModel,
  UserModel,
  WardenAssignmentModel,
} from '../models';
import { allocateStudent, assignWardenToHostel } from '../services/allocation.service';
import { hashPassword } from '../utils/password';

export interface SeedResult {
  hostelId: string;
  secondaryHostelId: string;
  blockId: string;
  roomId: string;
  secondaryRoomId: string;
  users: {
    adminId: string;
    studentId: string;
    wardenId: string;
    guardId: string;
  };
}

function assertNonProductionSeedTarget(uri: string, nodeEnv: string): void {
  if (nodeEnv === 'production') {
    throw new Error('Synthetic seed script cannot run in NODE_ENV=production');
  }
  const dbName = uri.match(/\/([^/?]+)(?:\?|$)/)?.[1] ?? '';
  if (/prod/i.test(dbName)) {
    throw new Error(`Refusing to seed database "${dbName}"`);
  }
}

/**
 * Idempotent synthetic seed for isolated dev/test environments only.
 * Accepts caller-supplied password (never embeds real student data or production credentials).
 */
export async function runSyntheticSeed(seedPassword: string): Promise<SeedResult> {
  if (!seedPassword || seedPassword.length < 12) {
    throw new Error('Seed password must be at least 12 characters');
  }

  const passwordHash = await hashPassword(seedPassword);

  const upsertUser = async (payload: {
    role: 'ADMIN' | 'STUDENT' | 'WARDEN' | 'SECURITY_GUARD';
    fullName: string;
    email: string;
    institutionalId: string;
    phone: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    department?: string;
    mustChangePassword: boolean;
  }) => {
    const existing = await UserModel.findOne({ institutionalId: payload.institutionalId });
    if (existing) {
      return existing;
    }
    return UserModel.create({
      ...payload,
      passwordHash,
      status: 'ACTIVE',
    });
  };

  const admin = await upsertUser({
    role: 'ADMIN',
    fullName: 'Synthetic Campus Admin',
    email: 'admin.synthetic@example.edu',
    institutionalId: 'SYN_ADM_01',
    phone: '+919000000001',
    mustChangePassword: false,
  });

  const warden = await upsertUser({
    role: 'WARDEN',
    fullName: 'Synthetic Hostel Warden',
    email: 'warden.synthetic@example.edu',
    institutionalId: 'SYN_WRD_01',
    phone: '+919000000002',
    mustChangePassword: false,
  });

  const student = await upsertUser({
    role: 'STUDENT',
    fullName: 'Synthetic Hostel Student',
    email: 'student.synthetic@example.edu',
    institutionalId: 'SYN_STU_01',
    phone: '+919000000003',
    emergencyContactName: 'Synthetic Guardian',
    emergencyContactPhone: '+919000000099',
    department: 'MCA',
    mustChangePassword: false,
  });

  const guard = await upsertUser({
    role: 'SECURITY_GUARD',
    fullName: 'Synthetic Gate Guard',
    email: 'guard.synthetic@example.edu',
    institutionalId: 'SYN_GRD_01',
    phone: '+919000000004',
    mustChangePassword: false,
  });

  let primaryHostel = await HostelModel.findOne({ code: 'SYN_BH1' });
  if (!primaryHostel) {
    primaryHostel = await HostelModel.create({
      name: 'Synthetic Boys Hostel 1',
      code: 'SYN_BH1',
      genderPolicy: 'BOYS',
      gateCount: 2,
      isActive: true,
    });
  }

  let secondaryHostel = await HostelModel.findOne({ code: 'SYN_GH1' });
  if (!secondaryHostel) {
    secondaryHostel = await HostelModel.create({
      name: 'Synthetic Girls Hostel 1',
      code: 'SYN_GH1',
      genderPolicy: 'GIRLS',
      gateCount: 1,
      isActive: true,
    });
  }

  let block = await BlockModel.findOne({ hostelId: primaryHostel._id, code: 'A' });
  if (!block) {
    block = await BlockModel.create({
      hostelId: primaryHostel._id,
      name: 'Block A',
      code: 'A',
      floors: 3,
      isActive: true,
    });
  }

  let room101 = await RoomModel.findOne({ blockId: block._id, roomNumber: '101' });
  if (!room101) {
    room101 = await RoomModel.create({
      hostelId: primaryHostel._id,
      blockId: block._id,
      roomNumber: '101',
      floor: 1,
      capacity: 2,
      currentOccupancy: 0,
      isActive: true,
    });
  }

  let room102 = await RoomModel.findOne({ blockId: block._id, roomNumber: '102' });
  if (!room102) {
    room102 = await RoomModel.create({
      hostelId: primaryHostel._id,
      blockId: block._id,
      roomNumber: '102',
      floor: 1,
      capacity: 2,
      currentOccupancy: 0,
      isActive: true,
    });
  }

  const existingAllocation = await StudentAllocationModel.findOne({
    studentId: student._id,
    isActive: true,
  });
  if (!existingAllocation) {
    await allocateStudent({
      studentId: String(student._id),
      hostelId: String(primaryHostel._id),
      blockId: String(block._id),
      roomId: String(room101._id),
      actorId: String(admin._id),
      actorRole: 'ADMIN',
    });
  }

  const existingWardenAssignment = await WardenAssignmentModel.findOne({
    wardenId: warden._id,
    hostelId: primaryHostel._id,
    isActive: true,
  });
  if (!existingWardenAssignment) {
    await assignWardenToHostel({
      wardenId: String(warden._id),
      hostelId: String(primaryHostel._id),
      isPrimary: true,
      actorId: String(admin._id),
      actorRole: 'ADMIN',
    });
  }

  const existingRule = await GatePassRuleModel.findOne({ hostelId: null });
  if (!existingRule) {
    await GatePassRuleModel.create({
      hostelId: null,
      updatedBy: admin._id,
    });
  }

  return {
    hostelId: String(primaryHostel._id),
    secondaryHostelId: String(secondaryHostel._id),
    blockId: String(block._id),
    roomId: String(room101._id),
    secondaryRoomId: String(room102._id),
    users: {
      adminId: String(admin._id),
      studentId: String(student._id),
      wardenId: String(warden._id),
      guardId: String(guard._id),
    },
  };
}

async function runCli(): Promise<void> {
  assertNonProductionSeedTarget(env.MONGODB_URI, env.NODE_ENV);
  const generatedTemp = `ChgpsDev!${crypto.randomBytes(6).toString('hex')}9`;
  const seedPassword = process.env.DEV_SEED_PASSWORD ?? generatedTemp;

  await connectDatabase(env.MONGODB_URI);
  try {
    const result = await runSyntheticSeed(seedPassword);
    console.log('[chgps-seed] Idempotent synthetic dev seed complete:', {
      ...result,
      syntheticIds: ['SYN_ADM_01', 'SYN_WRD_01', 'SYN_STU_01', 'SYN_GRD_01'],
    });
    if (!process.env.DEV_SEED_PASSWORD) {
      console.log(`[chgps-seed] Ephemeral dev password generated for this run: ${seedPassword}`);
    }
  } finally {
    await disconnectDatabase();
  }
}

if (require.main === module) {
  runCli().catch((err: unknown) => {
    console.error('[chgps-seed] failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
