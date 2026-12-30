import type {
  ApiErrorResponse,
  ApiSuccessResponse,
  AuthLoginResponseDto,
  AuthMeResponseDto,
  ErrorCode,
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

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    requiresAuth?: boolean;
    retryOn401?: boolean;
  } = {},
): Promise<T> {
  const { method = 'GET', body, requiresAuth = true, retryOn401 = true } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  const headers: Record<string, string> = {
    Accept: 'application/json',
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
      return apiRequest<T>(path, { method, body, requiresAuth, retryOn401: false });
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

  return parsed.data;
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
  ): Promise<AuthLoginResponseDto> =>
    apiRequest<AuthLoginResponseDto>('/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    }),
};
