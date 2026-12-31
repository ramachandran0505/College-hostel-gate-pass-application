import { z } from 'zod';
import {
  AUDIT_ACTIONS,
  HOSTEL_GENDER_POLICIES,
  PASS_STATUSES,
  PASS_TYPES,
  SCAN_TYPES,
  USER_ROLES,
  USER_STATUSES,
} from './enums';

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid 24-char ObjectId');
const hhmmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must use 24h HH:mm format');
const isoUtcDatetimeSchema = z.string().datetime({ offset: true });
const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[1-9]\d{7,14}$/, 'Invalid phone number');

export const gateIdSchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .regex(/^[A-Z0-9_]+$/, 'gateId must contain uppercase letters, digits, or underscores');

export const paginationQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const loginSchema = z
  .object({
    identifier: z.string().trim().min(2).max(120),
    password: z.string().min(8).max(128),
    deviceId: z.string().trim().min(2).max(128),
  })
  .strict();

export const refreshSchema = z
  .object({
    refreshToken: z.string().min(16).max(512),
    deviceId: z.string().trim().min(2).max(128),
  })
  .strict();

export const logoutSchema = z
  .object({
    refreshToken: z.string().min(16).max(512),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(8).max(128),
    newPassword: z
      .string()
      .min(8)
      .max(128)
      .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
      .regex(/[a-z]/, 'Password must include at least one lowercase letter')
      .regex(/\d/, 'Password must include at least one digit'),
  })
  .strict()
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must differ from current password',
    path: ['newPassword'],
  });

export const bootstrapAdminSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100),
    email: z.string().trim().email().toLowerCase(),
    institutionalId: z.string().trim().min(2).max(40).toUpperCase(),
    phone: phoneSchema,
    password: z
      .string()
      .min(12)
      .max(128)
      .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
      .regex(/[a-z]/, 'Password must include at least one lowercase letter')
      .regex(/\d/, 'Password must include at least one digit'),
  })
  .strict();

export const createPassSchema = z
  .object({
    passType: z.enum(PASS_TYPES),
    destination: z.string().trim().min(3).max(200),
    reason: z.string().trim().min(5).max(500),
    plannedOutAt: isoUtcDatetimeSchema,
    plannedReturnAt: isoUtcDatetimeSchema,
  })
  .strict()
  .refine((data) => new Date(data.plannedReturnAt) > new Date(data.plannedOutAt), {
    message: 'plannedReturnAt must be strictly after plannedOutAt',
    path: ['plannedReturnAt'],
  });

export const cancelPassSchema = z
  .object({
    cancellationNote: z.string().trim().max(300).optional(),
  })
  .strict();

export const approvePassSchema = z
  .object({
    plannedReturnAt: isoUtcDatetimeSchema.optional(),
    reviewNote: z.string().trim().max(300).optional(),
  })
  .strict();

export const rejectPassSchema = z
  .object({
    reason: z.string().trim().min(5).max(300),
  })
  .strict();

export const extendPassSchema = z
  .object({
    plannedReturnAt: isoUtcDatetimeSchema,
    reason: z.string().trim().min(5).max(300),
  })
  .strict();

export const verifyScanSchema = z
  .object({
    qrToken: z.string().trim().min(10).max(2048),
    scanType: z.enum(SCAN_TYPES),
    gateId: gateIdSchema,
    idempotencyKey: z.string().uuid(),
  })
  .strict();

export const manualVerifySchema = z
  .object({
    scanType: z.enum(SCAN_TYPES),
    gateId: gateIdSchema,
    reason: z.string().trim().min(5).max(300),
    idempotencyKey: z.string().uuid(),
  })
  .strict();

export const guardLookupQuerySchema = z
  .object({
    institutionalId: z.string().trim().min(2).max(64),
  })
  .strict();

export const passListQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(PASS_STATUSES).optional(),
  })
  .strict();

export const createHostelSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    code: z.string().trim().min(2).max(16).toUpperCase(),
    genderPolicy: z.enum(HOSTEL_GENDER_POLICIES),
    gateCount: z.number().int().min(1).max(20).default(1),
  })
  .strict();

export const createBlockSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    code: z.string().trim().min(1).max(16).toUpperCase(),
    floors: z.number().int().min(1).max(30),
  })
  .strict();

export const createRoomSchema = z
  .object({
    roomNumber: z.string().trim().min(1).max(20),
    floor: z.number().int().min(0).max(30),
    capacity: z.number().int().min(1).max(20),
  })
  .strict();

export const createUserSchema = z
  .object({
    role: z.enum(USER_ROLES),
    fullName: z.string().trim().min(2).max(100),
    email: z.string().trim().email().toLowerCase(),
    institutionalId: z.string().trim().min(2).max(40).toUpperCase(),
    phone: phoneSchema,
    emergencyContactName: z.string().trim().min(2).max(100).optional(),
    emergencyContactPhone: phoneSchema.optional(),
    department: z.string().trim().max(80).optional(),
    password: z
      .string()
      .min(8)
      .max(128)
      .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
      .regex(/[a-z]/, 'Password must include at least one lowercase letter')
      .regex(/\d/, 'Password must include at least one digit'),
    mustChangePassword: z.boolean().default(true),
    status: z.enum(USER_STATUSES).default('ACTIVE'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.role === 'STUDENT') {
      if (!data.emergencyContactName) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'emergencyContactName is required for STUDENT',
          path: ['emergencyContactName'],
        });
      }
      if (!data.emergencyContactPhone) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'emergencyContactPhone is required for STUDENT',
          path: ['emergencyContactPhone'],
        });
      }
    }
  });

export const updateHostelSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    code: z.string().trim().min(2).max(16).toUpperCase().optional(),
    genderPolicy: z.enum(HOSTEL_GENDER_POLICIES).optional(),
    gateCount: z.number().int().min(1).max(20).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be supplied to update hostel',
  });

export const updateBlockSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    code: z.string().trim().min(1).max(16).toUpperCase().optional(),
    floors: z.number().int().min(1).max(30).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be supplied to update block',
  });

export const updateRoomSchema = z
  .object({
    roomNumber: z.string().trim().min(1).max(20).optional(),
    floor: z.number().int().min(0).max(30).optional(),
    capacity: z.number().int().min(1).max(20).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be supplied to update room',
  });

export const adminUsersQuerySchema = paginationQuerySchema
  .extend({
    role: z.enum(USER_ROLES).optional(),
    status: z.enum(USER_STATUSES).optional(),
    query: z.string().trim().max(80).optional(),
  })
  .strict();

export const updateUserSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100).optional(),
    phone: phoneSchema.optional(),
    emergencyContactName: z.string().trim().min(2).max(100).optional(),
    emergencyContactPhone: phoneSchema.optional(),
    department: z.string().trim().max(80).optional(),
    status: z.enum(USER_STATUSES).optional(),
    role: z.enum(USER_ROLES).optional(),
    mustChangePassword: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be supplied to update user',
  });

export const allocateStudentSchema = z
  .object({
    studentId: objectIdSchema,
    hostelId: objectIdSchema,
    blockId: objectIdSchema,
    roomId: objectIdSchema,
  })
  .strict();

export const reassignStudentSchema = allocateStudentSchema;

export const assignWardenSchema = z
  .object({
    wardenId: objectIdSchema,
    hostelId: objectIdSchema,
    isPrimary: z.boolean().default(false),
  })
  .strict();

export const gatePassRuleSchema = z
  .object({
    hostelId: objectIdSchema.nullable().default(null),
    curfewStartTime: hhmmSchema.default('21:30'),
    curfewEndTime: hhmmSchema.default('05:30'),
    maxOutingHours: z.number().int().min(1).max(24).default(12),
    maxLeaveDays: z.number().int().min(1).max(90).default(15),
    maxActivePassesPerStudent: z.number().int().min(1).max(5).default(1),
    exitGraceMinutes: z.number().int().min(10).max(720).default(120),
    returnGraceMinutes: z.number().int().min(0).max(240).default(15),
    allowStudentEmergencyBypassCurfew: z.boolean().default(true),
    blackoutDates: z
      .array(
        z
          .object({
            startDate: isoUtcDatetimeSchema,
            endDate: isoUtcDatetimeSchema,
            reason: z.string().trim().min(3).max(200),
          })
          .strict()
          .refine((item) => new Date(item.endDate) >= new Date(item.startDate), {
            message: 'blackoutDates.endDate must be on or after startDate',
            path: ['endDate'],
          }),
      )
      .default([]),
  })
  .strict();

export const adminHostelQuerySchema = z
  .object({
    hostelId: objectIdSchema.optional(),
  })
  .strict();

export const adminReportsQuerySchema = z
  .object({
    hostelId: objectIdSchema.optional(),
    from: isoUtcDatetimeSchema.optional(),
    to: isoUtcDatetimeSchema.optional(),
  })
  .strict()
  .refine((data) => !data.from || !data.to || new Date(data.to) >= new Date(data.from), {
    message: 'to must be on or after from',
    path: ['to'],
  });

export const auditLogsQuerySchema = paginationQuerySchema
  .extend({
    action: z.enum(AUDIT_ACTIONS).optional(),
    actorId: objectIdSchema.optional(),
    hostelId: objectIdSchema.optional(),
    entityType: z.string().trim().min(1).max(64).optional(),
    from: isoUtcDatetimeSchema.optional(),
    to: isoUtcDatetimeSchema.optional(),
  })
  .strict();

export const wardenQueueQuerySchema = paginationQuerySchema
  .extend({
    hostelId: objectIdSchema.optional(),
    passType: z.enum(PASS_TYPES).optional(),
  })
  .strict();

export const wardenOutsideQuerySchema = paginationQuerySchema
  .extend({
    hostelId: objectIdSchema.optional(),
    status: z.enum(['CHECKED_OUT', 'OVERDUE']).optional(),
  })
  .strict();

export const wardenHistoryQuerySchema = paginationQuerySchema
  .extend({
    hostelId: objectIdSchema.optional(),
    status: z.enum(PASS_STATUSES).optional(),
    passType: z.enum(PASS_TYPES).optional(),
  })
  .strict();

export const adminAllocationsQuerySchema = paginationQuerySchema
  .extend({
    hostelId: objectIdSchema.optional(),
    studentId: objectIdSchema.optional(),
    activeOnly: z
      .enum(['true', 'false'])
      .transform((val) => val === 'true')
      .optional(),
  })
  .strict();

export const guardMovementsQuerySchema = paginationQuerySchema
  .extend({
    scanType: z.enum(SCAN_TYPES).optional(),
    gateId: gateIdSchema.optional(),
    hostelId: objectIdSchema.optional(),
  })
  .strict();

export const updateSelfProfileSchema = z
  .object({
    phone: phoneSchema.optional(),
    emergencyContactName: z.string().trim().min(2).max(100).optional(),
    emergencyContactPhone: phoneSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one contact field must be supplied',
  });

export const registerDeviceSchema = z
  .object({
    expoPushToken: z
      .string()
      .trim()
      .min(10)
      .max(256)
      .regex(
        /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9._-]+\]$/,
        'Must be a valid Expo push token format',
      ),
    deviceName: z.string().trim().min(1).max(120),
  })
  .strict();

export const notificationsQuerySchema = paginationQuerySchema
  .extend({
    unreadOnly: z
      .enum(['true', 'false'])
      .transform((val) => val === 'true')
      .optional(),
  })
  .strict();
