import type { UserRole, UserStatus } from './enums';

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
