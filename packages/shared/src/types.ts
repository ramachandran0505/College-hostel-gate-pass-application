import type {
  NotificationType,
  PassStatus,
  PassType,
  ScanType,
  UserRole,
  UserStatus,
  VerificationMethod,
} from './enums';

export interface ActiveAllocationSummaryDto {
  allocationId: string;
  hostelId: string;
  hostelCode: string;
  hostelName: string;
  blockId: string;
  blockCode: string;
  roomId: string;
  roomNumber: string;
  allocatedAt: string;
}

export interface AssignedHostelSummaryDto {
  assignmentId: string;
  hostelId: string;
  hostelCode: string;
  hostelName: string;
  isPrimary: boolean;
}

export interface AuthUserDto {
  id: string;
  role: UserRole;
  fullName: string;
  email: string;
  institutionalId: string;
  phone: string;
  department?: string;
  status: UserStatus;
  mustChangePassword: boolean;
  lastLoginAt?: string;
  activeAllocation?: ActiveAllocationSummaryDto | null;
  assignedHostels?: AssignedHostelSummaryDto[];
}

export interface AuthTokenPairDto {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}

export interface AuthLoginResponseDto extends AuthTokenPairDto {
  user: AuthUserDto;
}

export interface AuthMeResponseDto {
  user: AuthUserDto;
}

export interface GatePassAllocationSnapshotDto {
  hostelId: string;
  hostelCode: string;
  hostelName: string;
  blockId: string;
  blockCode: string;
  roomId: string;
  roomNumber: string;
  studentRollNumber: string;
}

export interface GatePassDto {
  id: string;
  passCode: string;
  studentId: string;
  studentName: string;
  studentRollNumber: string;
  hostelId: string;
  hostelCode: string;
  hostelName: string;
  blockId: string;
  blockCode: string;
  roomId: string;
  roomNumber: string;
  passType: PassType;
  status: PassStatus;
  priority: 'NORMAL' | 'URGENT';
  destination: string;
  reason: string;
  plannedOutAt: string;
  plannedReturnAt: string;
  exitWindowEnd?: string | null;
  overdueAt?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNote?: string | null;
  cancelledAt?: string | null;
  cancellationNote?: string | null;
  actualOutAt?: string | null;
  exitGate?: string | null;
  exitVerificationMethod?: VerificationMethod | null;
  actualInAt?: string | null;
  entryGate?: string | null;
  entryVerificationMethod?: VerificationMethod | null;
  isLateReturn: boolean;
  lateByMinutes: number;
  markedOverdueAt?: string | null;
  qrToken?: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Privacy-filtered Guard projection: NEVER exposes personal `reason` or `destination`.
 * Exposes `emergencyContactPhone` strictly when pass is OVERDUE or EMERGENCY.
 */
export interface GatePassGuardMaskedDto {
  id: string;
  passCode: string;
  passType: PassType;
  status: PassStatus;
  plannedOutAt: string;
  plannedReturnAt: string;
  exitWindowEnd?: string | null;
  actualOutAt?: string | null;
  exitGate?: string | null;
  actualInAt?: string | null;
  entryGate?: string | null;
  isLateReturn: boolean;
  lateByMinutes: number;
  student: {
    id: string;
    fullName: string;
    institutionalId: string;
    profilePhotoUrl?: string;
    hostelCode: string;
    hostelName: string;
    blockCode: string;
    roomNumber: string;
    emergencyContactPhone?: string;
  };
}

export interface VerifyScanResponseDto {
  verified: boolean;
  idempotentReplay: boolean;
  scanType: ScanType;
  verificationMethod: VerificationMethod;
  gateId: string;
  passCode: string;
  newStatus: PassStatus;
  timestamp: string;
  isLateReturn: boolean;
  lateByMinutes: number;
  student: GatePassGuardMaskedDto['student'];
}

export interface NotificationDto {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data: {
    passId?: string;
    passCode?: string;
    status?: PassStatus;
  };
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
}

export interface SocketPassCreatedPayload {
  passId: string;
  passCode: string;
  passType: PassType;
  hostelId: string;
  plannedOutAt: string;
}

export interface SocketPassUpdatedPayload {
  passId: string;
  passCode: string;
  previousStatus: PassStatus;
  status: PassStatus;
  updatedAt: string;
}

export interface SocketPassOverduePayload {
  passId: string;
  passCode: string;
  overdueMinutes: number;
}

export interface SocketNotificationNewPayload {
  notificationId: string;
  type: NotificationType;
  title: string;
  body: string;
  data: {
    passId?: string;
    passCode?: string;
    status?: PassStatus;
  };
}
