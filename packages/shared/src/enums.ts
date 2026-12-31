export const USER_ROLES = ['ADMIN', 'STUDENT', 'WARDEN', 'SECURITY_GUARD'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ['ACTIVE', 'SUSPENDED', 'INACTIVE'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const HOSTEL_GENDER_POLICIES = ['BOYS', 'GIRLS', 'COED'] as const;
export type HostelGenderPolicy = (typeof HOSTEL_GENDER_POLICIES)[number];

export const PASS_TYPES = ['OUTING', 'LEAVE', 'EMERGENCY'] as const;
export type PassType = (typeof PASS_TYPES)[number];

export const PASS_STATUSES = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'CHECKED_OUT',
  'COMPLETED',
  'EXPIRED',
  'OVERDUE',
] as const;
export type PassStatus = (typeof PASS_STATUSES)[number];

export const SCAN_TYPES = ['EXIT', 'ENTRY'] as const;
export type ScanType = (typeof SCAN_TYPES)[number];

export const VERIFICATION_METHODS = ['QR_SCAN', 'MANUAL_FALLBACK'] as const;
export type VerificationMethod = (typeof VERIFICATION_METHODS)[number];

export const NOTIFICATION_TYPES = [
  'PASS_CREATED',
  'PASS_APPROVED',
  'PASS_REJECTED',
  'PASS_CANCELLED',
  'PASS_EXITED',
  'PASS_RETURNED',
  'PASS_EXPIRED',
  'PASS_OVERDUE',
  'PASS_EXTENDED',
  'MANUAL_VERIFICATION',
  'EMERGENCY_ALERT',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const DEVICE_PLATFORMS = ['android'] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

export const AUDIT_ACTIONS = [
  'ADMIN_BOOTSTRAPPED',
  'AUTH_LOGIN_SUCCESS',
  'AUTH_LOGIN_FAILED',
  'AUTH_LOGOUT',
  'AUTH_LOGOUT_ALL',
  'AUTH_PASSWORD_CHANGED',
  'TOKEN_REUSE_DETECTED',
  'HOSTEL_CREATED',
  'HOSTEL_UPDATED',
  'BLOCK_CREATED',
  'BLOCK_UPDATED',
  'ROOM_CREATED',
  'ROOM_UPDATED',
  'USER_CREATED',
  'USER_UPDATED',
  'USER_STATUS_CHANGED',
  'ALLOCATION_CHANGED',
  'ALLOCATION_RELEASED',
  'ALLOCATION_REASSIGNED',
  'WARDEN_ASSIGNED',
  'WARDEN_UNASSIGNED',
  'PASS_CREATED',
  'PASS_APPROVED',
  'PASS_REJECTED',
  'PASS_CANCELLED',
  'PASS_EXTENDED',
  'PASS_EXPIRED',
  'PASS_MARKED_OVERDUE',
  'QR_EXIT_VERIFIED',
  'QR_ENTRY_VERIFIED',
  'QR_DUPLICATE_ATTEMPT',
  'QR_INVALID_OR_EXPIRED_ATTEMPT',
  'MANUAL_FALLBACK_EXIT',
  'MANUAL_FALLBACK_ENTRY',
  'UNAUTHORIZED_SCOPE_ATTEMPT',
  'RULE_UPDATED',
  'DEVICE_REGISTERED',
  'DEVICE_UNREGISTERED',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
