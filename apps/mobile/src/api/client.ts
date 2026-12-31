import type {
  ApiErrorResponse,
  ApiMeta,
  ApiSuccessResponse,
  AuditAction,
  AuthLoginResponseDto,
  AuthMeResponseDto,
  ErrorCode,
  GatePassDto,
  GatePassGuardMaskedDto,
  HostelGenderPolicy,
  NotificationDto,
  PassStatus,
  PassType,
  ScanType,
  UserRole,
  UserStatus,
  VerifyScanResponseDto,
} from '@chgps/shared';
import {
  clearSessionTokens,
  getAccessTokenInMemory,
  getOrCreateDeviceId,
  getStoredRefreshToken,
  saveStoredRefreshToken,
  setAccessTokenInMemory,
} from '../auth/tokenStorage';
import { MOBILE_ENV, getApiRootUrl } from '../config/env';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: ErrorCode | 'NETWORK_ERROR' | 'TIMEOUT_ERROR';

  constructor(
    status: number,
    code: ErrorCode | 'NETWORK_ERROR' | 'TIMEOUT_ERROR',
    message: string,
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type SessionInvalidListener = (reason: string) => void;
let onSessionInvalid: SessionInvalidListener | null = null;

export function setSessionInvalidListener(listener: SessionInvalidListener | null): void {
  onSessionInvalid = listener;
}

// Single-flight mutex so concurrent 401 responses share one /auth/refresh request.
let inflightRefresh: Promise<string | null> | null = null;

export async function refreshSessionSingleFlight(): Promise<string | null> {
  if (inflightRefresh) {
    return inflightRefresh;
  }

  inflightRefresh = (async () => {
    const refreshToken = await getStoredRefreshToken();
    if (!refreshToken) {
      await clearSessionTokens();
      return null;
    }

    const deviceId = await getOrCreateDeviceId();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);

    try {
      const res = await fetch(`${MOBILE_ENV.apiBaseUrl}/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ refreshToken, deviceId }),
        signal: controller.signal,
      });

      const body = (await res.json()) as
        ApiSuccessResponse<AuthLoginResponseDto> | ApiErrorResponse;

      if (!res.ok || !body.success) {
        await clearSessionTokens();
        const reason = !body.success
          ? body.error.code === 'USER_INACTIVE'
            ? 'Your account has been suspended or deactivated.'
            : 'Your session expired or was revoked. Please sign in again.'
          : 'Your session expired. Please sign in again.';
        onSessionInvalid?.(reason);
        return null;
      }

      setAccessTokenInMemory(body.data.accessToken);
      await saveStoredRefreshToken(body.data.refreshToken);
      return body.data.accessToken;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      inflightRefresh = null;
    }
  })();

  return inflightRefresh;
}

export async function apiRequestWithMeta<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    requiresAuth?: boolean;
    retryOn401?: boolean;
    extraHeaders?: Record<string, string>;
  } = {},
): Promise<{ data: T; meta: ApiMeta }> {
  const { method = 'GET', body, requiresAuth = true, retryOn401 = true, extraHeaders } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...extraHeaders,
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (requiresAuth) {
    const token = getAccessTokenInMemory();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let response: Response;
  try {
    response = await fetch(`${MOBILE_ENV.apiBaseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiClientError(0, 'TIMEOUT_ERROR', 'Request timed out. Check network connection.');
    }
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      'Cannot reach CHGPS server. Check network and retry.',
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 401 && requiresAuth && retryOn401) {
    const nextToken = await refreshSessionSingleFlight();
    if (nextToken) {
      return apiRequestWithMeta<T>(path, {
        method,
        body,
        requiresAuth,
        retryOn401: false,
        extraHeaders,
      });
    }
  }

  const parsed = (await response.json()) as ApiSuccessResponse<T> | ApiErrorResponse;
  if (!response.ok || !parsed.success) {
    const errPayload = !parsed.success ? parsed.error : null;
    if (errPayload?.code === 'USER_INACTIVE') {
      await clearSessionTokens();
      onSessionInvalid?.('Your account has been suspended or deactivated.');
    }
    throw new ApiClientError(
      response.status,
      errPayload?.code ?? 'INTERNAL_ERROR',
      errPayload?.message ?? `Request failed (${response.status})`,
    );
  }

  return { data: parsed.data, meta: parsed.meta };
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    requiresAuth?: boolean;
    retryOn401?: boolean;
    extraHeaders?: Record<string, string>;
  } = {},
): Promise<T> {
  const res = await apiRequestWithMeta<T>(path, options);
  return res.data;
}

export async function checkApiHealth(): Promise<{
  ok: boolean;
  service?: string;
  databaseState?: string;
  timestampUtc?: string;
  error?: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const root = getApiRootUrl(MOBILE_ENV.apiBaseUrl);
    const res = await fetch(`${root}/health`, { signal: controller.signal });
    const json = (await res.json()) as {
      success?: boolean;
      data?: {
        service?: string;
        timestampUtc?: string;
        database?: { stateLabel?: string };
      };
    };
    if (!res.ok || !json.success) {
      return {
        ok: false,
        error: `API degraded (HTTP ${res.status})`,
      };
    }
    return {
      ok: true,
      service: json.data?.service ?? 'chgps-api',
      databaseState: json.data?.database?.stateLabel ?? 'connected',
      timestampUtc: json.data?.timestampUtc,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach API',
    };
  } finally {
    clearTimeout(timer);
  }
}

export const authApi = {
  login: async (identifier: string, password: string): Promise<AuthLoginResponseDto> => {
    const deviceId = await getOrCreateDeviceId();
    return apiRequest<AuthLoginResponseDto>('/auth/login', {
      method: 'POST',
      body: { identifier, password, deviceId },
      requiresAuth: false,
      retryOn401: false,
    });
  },
  me: () => apiRequest<AuthMeResponseDto>('/auth/me', { method: 'GET' }),
  logout: async () => {
    const refreshToken = await getStoredRefreshToken();
    if (!refreshToken) return;
    await apiRequest<{ loggedOut: boolean }>('/auth/logout', {
      method: 'POST',
      body: { refreshToken },
    });
  },
  logoutAll: () => apiRequest<{ loggedOutAll: boolean }>('/auth/logout-all', { method: 'POST' }),
  changePassword: async (
    currentPassword: string,
    newPassword: string,
  ): Promise<AuthLoginResponseDto> => {
    const deviceId = await getOrCreateDeviceId();
    return apiRequest<AuthLoginResponseDto>('/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
      retryOn401: false,
      extraHeaders: { 'X-Device-Id': deviceId },
    });
  },
};

function toQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      sp.set(k, String(v));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}

export interface GatePassRuleDto {
  hostelId: string | null;
  curfewStartTime: string;
  curfewEndTime: string;
  maxOutingHours: number;
  maxLeaveDays: number;
  maxActivePassesPerStudent: number;
  exitGraceMinutes: number;
  returnGraceMinutes: number;
  allowStudentEmergencyBypassCurfew: boolean;
  blackoutDates: Array<{ startDate: string; endDate: string; reason: string }>;
}

export const meApi = {
  updateProfile: (body: {
    phone?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
  }) => apiRequest<AuthMeResponseDto>('/me/profile', { method: 'PATCH', body }),
  registerDevice: (body: { expoPushToken: string; deviceName: string }) =>
    apiRequest<{
      device: {
        id: string;
        platform: string;
        deviceName: string;
        isActive: boolean;
        lastSeenAt: string;
      };
    }>('/me/devices', { method: 'POST', body }),
  unregisterDevice: (token: string) =>
    apiRequest<{ unregistered: boolean }>(`/me/devices/${encodeURIComponent(token)}`, {
      method: 'DELETE',
    }),
  listNotifications: (params: { page?: number; limit?: number; unreadOnly?: boolean } = {}) =>
    apiRequestWithMeta<{ notifications: NotificationDto[]; unreadCount: number }>(
      `/me/notifications${toQueryString(params)}`,
    ),
  markNotificationRead: (id: string) =>
    apiRequest<{ notification: NotificationDto }>(`/me/notifications/${id}/read`, {
      method: 'PATCH',
    }),
  markAllNotificationsRead: () =>
    apiRequest<{ markedCount: number }>('/me/notifications/read-all', { method: 'PATCH' }),
};

export const gatePassApi = {
  getApplicableRule: () => apiRequest<{ rule: GatePassRuleDto }>('/gate-passes/rules'),
  createPass: (body: {
    passType: PassType;
    destination: string;
    reason: string;
    plannedOutAt: string;
    plannedReturnAt: string;
  }) => apiRequest<{ gatePass: GatePassDto }>('/gate-passes', { method: 'POST', body }),
  listMyPasses: (params: { page?: number; limit?: number; status?: PassStatus } = {}) =>
    apiRequestWithMeta<{ gatePasses: GatePassDto[] }>(`/gate-passes/my${toQueryString(params)}`),
  getPassById: (id: string) => apiRequest<{ gatePass: GatePassDto }>(`/gate-passes/${id}`),
  cancelPass: (id: string, cancellationNote?: string) =>
    apiRequest<{ gatePass: GatePassDto }>(`/gate-passes/${id}/cancel`, {
      method: 'POST',
      body: cancellationNote ? { cancellationNote } : {},
    }),
  wardenQueue: (
    params: { page?: number; limit?: number; hostelId?: string; passType?: PassType } = {},
  ) =>
    apiRequestWithMeta<{ gatePasses: GatePassDto[] }>(
      `/gate-passes/warden/queue${toQueryString(params)}`,
    ),
  wardenOutside: (
    params: {
      page?: number;
      limit?: number;
      hostelId?: string;
      status?: 'CHECKED_OUT' | 'OVERDUE';
    } = {},
  ) =>
    apiRequestWithMeta<{ gatePasses: GatePassDto[] }>(
      `/gate-passes/warden/outside${toQueryString(params)}`,
    ),
  wardenHistory: (
    params: {
      page?: number;
      limit?: number;
      hostelId?: string;
      status?: PassStatus;
      passType?: PassType;
    } = {},
  ) =>
    apiRequestWithMeta<{ gatePasses: GatePassDto[] }>(
      `/gate-passes/warden/history${toQueryString(params)}`,
    ),
  approvePass: (id: string, body: { plannedReturnAt?: string; reviewNote?: string } = {}) =>
    apiRequest<{ gatePass: GatePassDto }>(`/gate-passes/${id}/approve`, { method: 'POST', body }),
  rejectPass: (id: string, reason: string) =>
    apiRequest<{ gatePass: GatePassDto }>(`/gate-passes/${id}/reject`, {
      method: 'POST',
      body: { reason },
    }),
  extendPass: (id: string, body: { plannedReturnAt: string; reason: string }) =>
    apiRequest<{ gatePass: GatePassDto }>(`/gate-passes/${id}/extend`, { method: 'POST', body }),
  verifyScan: (body: {
    qrToken: string;
    scanType: ScanType;
    gateId: string;
    idempotencyKey: string;
  }) => apiRequest<VerifyScanResponseDto>('/gate-passes/verify-scan', { method: 'POST', body }),
  guardLookup: (institutionalId: string) =>
    apiRequest<{
      student: {
        id: string;
        fullName: string;
        institutionalId: string;
        status: UserStatus;
        profilePhotoUrl?: string;
        hostelCode: string | null;
        hostelName: string | null;
        blockCode: string | null;
        roomNumber: string | null;
      };
      activePasses: GatePassGuardMaskedDto[];
    }>(`/gate-passes/guard/lookup${toQueryString({ institutionalId })}`),
  guardMovements: (
    params: { page?: number; limit?: number; scanType?: ScanType; gateId?: string } = {},
  ) =>
    apiRequestWithMeta<{ movements: GatePassGuardMaskedDto[]; outsideCount: number }>(
      `/gate-passes/guard/movements${toQueryString(params)}`,
    ),
  manualVerify: (
    id: string,
    body: { scanType: ScanType; gateId: string; reason: string; idempotencyKey: string },
  ) =>
    apiRequest<VerifyScanResponseDto>(`/gate-passes/${id}/manual-verify`, {
      method: 'POST',
      body,
    }),
};

export interface AdminHostelDto {
  id: string;
  name: string;
  code: string;
  genderPolicy: HostelGenderPolicy;
  gateCount: number;
  isActive: boolean;
  occupancy?: {
    hostelId: string;
    totalCapacity: number;
    occupiedBeds: number;
    availableBeds: number;
    activeRooms: number;
  };
}

export interface AdminBlockDto {
  id: string;
  hostelId: string;
  name: string;
  code: string;
  floors: number;
  isActive: boolean;
}

export interface AdminRoomDto {
  id: string;
  hostelId: string;
  blockId: string;
  roomNumber: string;
  floor: number;
  capacity: number;
  currentOccupancy: number;
  isActive: boolean;
}

export interface AdminUserDto {
  id: string;
  role: UserRole;
  fullName: string;
  email: string;
  institutionalId: string;
  phone: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  department?: string;
  status: UserStatus;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  deactivatedAt: string | null;
  createdAt: string;
}

export interface AdminAllocationDto {
  id: string;
  studentId: string;
  studentName: string;
  studentRollNumber: string;
  hostelId: string;
  hostelCode: string;
  blockId: string;
  blockCode: string;
  roomId: string;
  roomNumber: string;
  isActive: boolean;
  allocatedAt: string;
  releasedAt: string | null;
}

export interface AdminWardenAssignmentDto {
  id: string;
  wardenId: string;
  hostelId: string;
  hostelCode: string;
  isPrimary: boolean;
  isActive: boolean;
  assignedAt: string;
}

export interface AdminReportSummaryDto {
  activeUsersByRole: Record<string, number>;
  activeStudentAllocations: number;
  occupancyByHostel: Array<{
    hostelId: string;
    hostelCode: string;
    hostelName: string;
    totalCapacity: number;
    occupiedBeds: number;
    availableBeds: number;
    activeRooms: number;
  }>;
  passesByStatus: Record<string, number>;
  passesByType: Record<string, number>;
  lateReturnCount: number;
}

export interface AuditLogDto {
  id: string;
  actorId: string | null;
  actorRole: string | null;
  action: AuditAction;
  entityType: string;
  entityId: string;
  hostelId: string | null;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}

export const adminApi = {
  listHostels: () => apiRequest<{ hostels: AdminHostelDto[] }>('/admin/hostels'),
  createHostel: (body: {
    name: string;
    code: string;
    genderPolicy: HostelGenderPolicy;
    gateCount: number;
  }) => apiRequest<{ hostel: AdminHostelDto }>('/admin/hostels', { method: 'POST', body }),
  updateHostel: (
    id: string,
    body: {
      name?: string;
      code?: string;
      genderPolicy?: HostelGenderPolicy;
      gateCount?: number;
      isActive?: boolean;
    },
  ) => apiRequest<{ hostel: AdminHostelDto }>(`/admin/hostels/${id}`, { method: 'PATCH', body }),
  listBlocks: (hostelId: string) =>
    apiRequest<{ blocks: AdminBlockDto[] }>(`/admin/hostels/${hostelId}/blocks`),
  createBlock: (hostelId: string, body: { name: string; code: string; floors: number }) =>
    apiRequest<{ block: AdminBlockDto }>(`/admin/hostels/${hostelId}/blocks`, {
      method: 'POST',
      body,
    }),
  updateBlock: (
    id: string,
    body: { name?: string; code?: string; floors?: number; isActive?: boolean },
  ) => apiRequest<{ block: AdminBlockDto }>(`/admin/blocks/${id}`, { method: 'PATCH', body }),
  listRooms: (blockId: string) =>
    apiRequest<{ rooms: AdminRoomDto[] }>(`/admin/blocks/${blockId}/rooms`),
  createRoom: (blockId: string, body: { roomNumber: string; floor: number; capacity: number }) =>
    apiRequest<{ room: AdminRoomDto }>(`/admin/blocks/${blockId}/rooms`, { method: 'POST', body }),
  updateRoom: (
    id: string,
    body: { roomNumber?: string; floor?: number; capacity?: number; isActive?: boolean },
  ) => apiRequest<{ room: AdminRoomDto }>(`/admin/rooms/${id}`, { method: 'PATCH', body }),
  listUsers: (
    params: {
      page?: number;
      limit?: number;
      role?: UserRole;
      status?: UserStatus;
      query?: string;
    } = {},
  ) => apiRequestWithMeta<{ users: AdminUserDto[] }>(`/admin/users${toQueryString(params)}`),
  createUser: (body: {
    role: UserRole;
    fullName: string;
    email: string;
    institutionalId: string;
    phone: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    department?: string;
    password: string;
    mustChangePassword: boolean;
    status: UserStatus;
  }) => apiRequest<{ user: AdminUserDto }>('/admin/users', { method: 'POST', body }),
  updateUser: (
    id: string,
    body: {
      fullName?: string;
      phone?: string;
      emergencyContactName?: string;
      emergencyContactPhone?: string;
      department?: string;
      status?: UserStatus;
      role?: UserRole;
      mustChangePassword?: boolean;
    },
  ) => apiRequest<{ user: AdminUserDto }>(`/admin/users/${id}`, { method: 'PATCH', body }),
  listAllocations: (
    params: { page?: number; limit?: number; hostelId?: string; activeOnly?: boolean } = {},
  ) =>
    apiRequestWithMeta<{ allocations: AdminAllocationDto[] }>(
      `/admin/allocations${toQueryString(params)}`,
    ),
  allocateStudent: (body: {
    studentId: string;
    hostelId: string;
    blockId: string;
    roomId: string;
  }) =>
    apiRequest<{ allocation: AdminAllocationDto }>('/admin/allocations', { method: 'POST', body }),
  reassignStudent: (body: {
    studentId: string;
    hostelId: string;
    blockId: string;
    roomId: string;
  }) =>
    apiRequest<{ allocation: AdminAllocationDto }>('/admin/allocations/reassign', {
      method: 'POST',
      body,
    }),
  releaseAllocation: (id: string) =>
    apiRequest<{ allocation: AdminAllocationDto }>(`/admin/allocations/${id}/release`, {
      method: 'POST',
    }),
  listWardenAssignments: (hostelId?: string) =>
    apiRequest<{ assignments: AdminWardenAssignmentDto[] }>(
      `/admin/warden-assignments${toQueryString({ hostelId })}`,
    ),
  assignWarden: (body: { wardenId: string; hostelId: string; isPrimary?: boolean }) =>
    apiRequest<{ assignment: AdminWardenAssignmentDto }>('/admin/warden-assignments', {
      method: 'POST',
      body,
    }),
  unassignWarden: (id: string) =>
    apiRequest<{ assignment: AdminWardenAssignmentDto }>(`/admin/warden-assignments/${id}`, {
      method: 'DELETE',
    }),
  getRule: (hostelId?: string) =>
    apiRequest<{ rule: GatePassRuleDto }>(`/admin/rules${toQueryString({ hostelId })}`),
  upsertRule: (body: GatePassRuleDto) =>
    apiRequest<{ rule: GatePassRuleDto }>('/admin/rules', { method: 'PUT', body }),
  getSummaryReport: (params: { hostelId?: string } = {}) =>
    apiRequest<{ summary: AdminReportSummaryDto }>(
      `/admin/reports/summary${toQueryString(params)}`,
    ),
  listAuditLogs: (
    params: { page?: number; limit?: number; action?: AuditAction; hostelId?: string } = {},
  ) =>
    apiRequestWithMeta<{ auditLogs: AuditLogDto[] }>(`/admin/audit-logs${toQueryString(params)}`),
};
