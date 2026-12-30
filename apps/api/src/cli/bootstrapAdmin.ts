import { bootstrapAdminSchema } from '@chgps/shared';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { env } from '../config/env';
import { UserModel } from '../models';
import { recordAuditEvent } from '../services/audit.service';
import { hashPassword } from '../utils/password';

export interface BootstrapAdminInput {
  fullName: string;
  email: string;
  institutionalId: string;
  phone: string;
  password: string;
}

export async function bootstrapInitialAdmin(input: BootstrapAdminInput): Promise<{
  created: boolean;
  adminId: string;
}> {
  const validated = bootstrapAdminSchema.parse(input);

  const existingAdmin = await UserModel.findOne({ role: 'ADMIN' });
  if (existingAdmin) {
    return { created: false, adminId: String(existingAdmin._id) };
  }

  const passwordHash = await hashPassword(validated.password);
  const admin = await UserModel.create({
    role: 'ADMIN',
    fullName: validated.fullName,
    email: validated.email,
    institutionalId: validated.institutionalId,
    phone: validated.phone,
    passwordHash,
    mustChangePassword: false,
    status: 'ACTIVE',
  });

  await recordAuditEvent({
    actorId: admin._id,
    actorRole: 'ADMIN',
    action: 'ADMIN_BOOTSTRAPPED',
    entityType: 'User',
    entityId: String(admin._id),
    metadata: { institutionalId: admin.institutionalId },
  });

  return { created: true, adminId: String(admin._id) };
}

async function runCli(): Promise<void> {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL;
  const institutionalId = process.env.BOOTSTRAP_ADMIN_ID;
  const fullName = process.env.BOOTSTRAP_ADMIN_NAME;
  const phone = process.env.BOOTSTRAP_ADMIN_PHONE;
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;

  if (!email || !institutionalId || !fullName || !phone || !password) {
    throw new Error(
      'Missing required environment variables: BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_ID, BOOTSTRAP_ADMIN_NAME, BOOTSTRAP_ADMIN_PHONE, BOOTSTRAP_ADMIN_PASSWORD',
    );
  }

  await connectDatabase(env.MONGODB_URI);
  try {
    const result = await bootstrapInitialAdmin({
      fullName,
      email,
      institutionalId,
      phone,
      password,
    });
    console.log(
      result.created
        ? `[chgps-bootstrap] Initial ADMIN created (id=${result.adminId})`
        : `[chgps-bootstrap] ADMIN already exists (id=${result.adminId}); no changes made`,
    );
  } finally {
    await disconnectDatabase();
  }
}

if (require.main === module) {
  runCli().catch((err: unknown) => {
    console.error('[chgps-bootstrap] failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
