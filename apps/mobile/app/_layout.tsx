import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { AuthProvider, getHomeRouteForRole, useAuth } from '../src/auth/AuthContext';
import { RealtimeProvider } from '../src/realtime/RealtimeContext';
import { ThemeContext, type ThemePreference, useChgpsTheme } from '../src/theme/ThemeContext';
import { getChgpsPalette } from '../src/theme/tokens';

function RootNavigationGuard() {
  const { initializing, user } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const { palette, resolvedScheme } = useChgpsTheme();

  useEffect(() => {
    if (initializing) {
      return;
    }

    const topGroup = segments[0];
    const secondSegment = segments[1];
    const inAuthGroup = topGroup === '(auth)';

    if (!user) {
      if (!inAuthGroup || secondSegment !== 'login') {
        router.replace('/(auth)/login');
      }
      return;
    }

    if (user.mustChangePassword) {
      if (!inAuthGroup || secondSegment !== 'change-password') {
        router.replace('/(auth)/change-password');
      }
      return;
    }

    if (topGroup === 'inbox') {
      return;
    }

    const expectedHome = getHomeRouteForRole(user.role);
    const expectedGroup = expectedHome.replace('/', '');

    if (inAuthGroup && secondSegment === 'change-password') {
      return;
    }

    if (topGroup !== expectedGroup) {
      router.replace(expectedHome);
    }
  }, [initializing, user, segments, router]);

  return (
    <>
      <StatusBar style={resolvedScheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: palette.surface },
          headerTintColor: palette.textPrimary,
          contentStyle: { backgroundColor: palette.canvas },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen
          name="(auth)/login"
          options={{ title: 'CHGPS Sign In', headerBackVisible: false }}
        />
        <Stack.Screen name="(auth)/change-password" options={{ title: 'Update Password' }} />
        <Stack.Screen name="inbox" options={{ title: 'Notification Inbox' }} />
        <Stack.Screen name="(student)" options={{ headerShown: false }} />
        <Stack.Screen name="(warden)" options={{ headerShown: false }} />
        <Stack.Screen name="(guard)" options={{ headerShown: false }} />
        <Stack.Screen name="(admin)" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const systemScheme = useColorScheme();
  const [preference, setPreference] = useState<ThemePreference>('system');

  const resolvedScheme: 'light' | 'dark' =
    preference === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : preference;

  const palette = useMemo(() => getChgpsPalette(resolvedScheme), [resolvedScheme]);
  const themeValue = useMemo(
    () => ({ preference, resolvedScheme, palette, setPreference }),
    [preference, resolvedScheme, palette],
  );

  return (
    <ThemeContext.Provider value={themeValue}>
      <AuthProvider>
        <RealtimeProvider>
          <RootNavigationGuard />
        </RealtimeProvider>
      </AuthProvider>
    </ThemeContext.Provider>
  );
}
