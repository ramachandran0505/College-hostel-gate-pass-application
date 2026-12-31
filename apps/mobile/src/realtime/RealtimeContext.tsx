import type {
  SocketNotificationNewPayload,
  SocketPassOverduePayload,
  SocketPassUpdatedPayload,
} from '@chgps/shared';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Platform } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { meApi } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import {
  clearAllCachedPasses,
  clearPushConsentForUser,
  getStoredPushConsent,
  savePushConsent,
} from '../auth/qrCache';
import { getAccessTokenInMemory, clearSessionTokens } from '../auth/tokenStorage';
import { getApiRootUrl, MOBILE_ENV } from '../config/env';

export type PushRegistrationStatus =
  'disabled' | 'registering' | 'registered' | 'permission_denied' | 'fcm_unavailable';

export interface RealtimeContextValue {
  socketConnected: boolean;
  realtimeTick: number;
  unreadCount: number;
  pushEnabled: boolean;
  pushStatus: PushRegistrationStatus;
  pushStatusNote: string | null;
  refreshUnreadCount: () => Promise<void>;
  enablePushNotifications: () => Promise<void>;
  disablePushNotifications: () => Promise<void>;
  openAuthorizedNotificationTarget: (data: {
    passId?: string;
    status?: string;
    type?: string;
  }) => void;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

async function ensureAndroidChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('gate-pass-updates', {
    name: 'Gate Pass Updates',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 200, 120, 200],
  });
  await Notifications.setNotificationChannelAsync('urgent-alerts', {
    name: 'Urgent & Overdue Alerts',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 300, 150, 300],
  });
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user, refreshProfile, signOut } = useAuth();
  const userId = user?.id ?? null;
  const userRole = user?.role ?? null;
  const mustChangePassword = user?.mustChangePassword ?? false;
  const router = useRouter();
  const socketRef = useRef<Socket | null>(null);

  const [socketConnected, setSocketConnected] = useState(false);
  const [realtimeTick, setRealtimeTick] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushStatus, setPushStatus] = useState<PushRegistrationStatus>('disabled');
  const [pushStatusNote, setPushStatusNote] = useState<string | null>(null);

  const refreshUnreadCount = useCallback(async () => {
    if (!userId || mustChangePassword) {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await meApi.listNotifications({ page: 1, limit: 1, unreadOnly: true });
      setUnreadCount(res.data.unreadCount);
    } catch {
      // Preserve last count when temporarily offline.
    }
  }, [userId, mustChangePassword]);

  const openAuthorizedNotificationTarget = useCallback(
    (data: { passId?: string; status?: string; type?: string }) => {
      if (!userId || mustChangePassword || !userRole) return;
      if (userRole === 'STUDENT' && data.passId) {
        router.push(`/(student)/passes/${data.passId}` as never);
        return;
      }
      if (userRole === 'WARDEN') {
        if (data.status === 'OVERDUE' || data.type === 'PASS_OVERDUE') {
          router.push('/(warden)/outside');
        } else {
          router.push('/(warden)');
        }
        return;
      }
      if (userRole === 'SECURITY_GUARD') {
        router.push('/(guard)/movements');
        return;
      }
      router.push('/inbox');
    },
    [router, userId, userRole, mustChangePassword],
  );

  // Restore saved push consent state cleanly for the authenticated account
  useEffect(() => {
    if (!userId || mustChangePassword) {
      setPushEnabled(false);
      setPushStatus('disabled');
      setPushStatusNote(null);
      setUnreadCount(0);
      return;
    }

    let active = true;
    void (async () => {
      await ensureAndroidChannels().catch(() => undefined);
      await refreshUnreadCount();
      const stored = await getStoredPushConsent(userId);
      if (!active) return;
      setPushEnabled(stored.enabled);
      if (stored.enabled && stored.token) {
        setPushStatus('registered');
        setPushStatusNote('Registered with CHGPS notification service.');
      } else if (stored.enabled) {
        setPushStatus('fcm_unavailable');
        setPushStatusNote(
          'Consent saved, but Firebase/FCM credentials (google-services.json / EAS projectId) or Play Services device are unavailable in this build.',
        );
      } else {
        setPushStatus('disabled');
        setPushStatusNote(null);
      }
    })();

    return () => {
      active = false;
    };
  }, [userId, mustChangePassword, refreshUnreadCount]);

  // Listen for notification taps & route safely inside active role group
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const rawData = response.notification.request.content.data as
        { passId?: string; status?: string; type?: string } | undefined;
      if (rawData) {
        openAuthorizedNotificationTarget(rawData);
      }
    });
    return () => sub.remove();
  }, [openAuthorizedNotificationTarget]);

  // Socket.IO authenticated connection & clean teardown
  useEffect(() => {
    const accessToken = getAccessTokenInMemory();
    if (!userId || mustChangePassword || !accessToken) {
      if (socketRef.current) {
        socketRef.current.removeAllListeners();
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setSocketConnected(false);
      return;
    }

    const socket = io(getApiRootUrl(MOBILE_ENV.apiBaseUrl), {
      transports: ['websocket'],
      auth: { token: accessToken },
      reconnection: true,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 8000,
    });
    socketRef.current = socket;

    const bump = () => setRealtimeTick((n) => n + 1);

    socket.on('connect', () => {
      setSocketConnected(true);
      bump();
    });
    socket.on('disconnect', () => {
      setSocketConnected(false);
    });
    socket.on('pass:created', bump);
    socket.on('pass:updated', (_payload: SocketPassUpdatedPayload) => {
      bump();
      void refreshUnreadCount();
    });
    socket.on('pass:overdue', (_payload: SocketPassOverduePayload) => {
      bump();
      void refreshUnreadCount();
    });
    socket.on('notification:new', (_payload: SocketNotificationNewPayload) => {
      setUnreadCount((c) => c + 1);
      bump();
    });
    socket.on('session:revoked', () => {
      void (async () => {
        await Promise.all([clearSessionTokens(), clearAllCachedPasses()]);
        await refreshProfile().catch(() => signOut());
      })();
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
      setSocketConnected(false);
    };
  }, [userId, mustChangePassword, refreshUnreadCount, refreshProfile, signOut]);

  const enablePushNotifications = useCallback(async () => {
    if (!userId) return;
    setPushStatus('registering');
    setPushStatusNote(null);

    try {
      await ensureAndroidChannels();
      const existingPerm = await Notifications.getPermissionsAsync();
      let status = existingPerm.status;
      if (status !== 'granted') {
        const reqPerm = await Notifications.requestPermissionsAsync();
        status = reqPerm.status;
      }

      if (status !== 'granted') {
        await savePushConsent(userId, false, null);
        setPushEnabled(false);
        setPushStatus('permission_denied');
        setPushStatusNote('Notification permission denied in Android settings.');
        return;
      }

      const projectId =
        (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas
          ?.projectId ?? Constants.easConfig?.projectId;

      if (!projectId) {
        await savePushConsent(userId, true, null);
        setPushEnabled(true);
        setPushStatus('fcm_unavailable');
        setPushStatusNote(
          'Notification permission granted and local channels active, but remote FCM requires an EAS projectId and Firebase google-services.json on a supported device.',
        );
        return;
      }

      const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
      await meApi.registerDevice({
        expoPushToken: tokenRes.data,
        deviceName: Constants.deviceName ?? 'Android Device',
      });
      await savePushConsent(userId, true, tokenRes.data);
      setPushEnabled(true);
      setPushStatus('registered');
      setPushStatusNote('Device registered for live CHGPS push notifications.');
    } catch (err: unknown) {
      await savePushConsent(userId, true, null);
      setPushEnabled(true);
      setPushStatus('fcm_unavailable');
      setPushStatusNote(
        err instanceof Error
          ? `Remote FCM push unavailable here (${err.message}). Local alerts and Socket.IO realtime remain active.`
          : 'Remote FCM push unavailable on this emulator/build without Firebase config.',
      );
    }
  }, [userId]);

  const disablePushNotifications = useCallback(async () => {
    if (!userId) return;
    const stored = await getStoredPushConsent(userId);
    if (stored.token) {
      await meApi.unregisterDevice(stored.token).catch(() => undefined);
    }
    await clearPushConsentForUser(userId);
    setPushEnabled(false);
    setPushStatus('disabled');
    setPushStatusNote('Push notifications turned off for this device.');
  }, [userId]);

  const value = useMemo(
    () => ({
      socketConnected,
      realtimeTick,
      unreadCount,
      pushEnabled,
      pushStatus,
      pushStatusNote,
      refreshUnreadCount,
      enablePushNotifications,
      disablePushNotifications,
      openAuthorizedNotificationTarget,
    }),
    [
      socketConnected,
      realtimeTick,
      unreadCount,
      pushEnabled,
      pushStatus,
      pushStatusNote,
      refreshUnreadCount,
      enablePushNotifications,
      disablePushNotifications,
      openAuthorizedNotificationTarget,
    ],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeContextValue {
  const ctx = useContext(RealtimeContext);
  if (!ctx) {
    throw new Error('useRealtime must be used inside RealtimeProvider');
  }
  return ctx;
}
