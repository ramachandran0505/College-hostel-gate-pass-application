import { CHGPS_DISPLAY_TIMEZONE, PASS_STATUSES, formatIstDateTime } from '@chgps/shared';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MOBILE_ENV, getApiRootUrl } from '../src/config/env';
import { useChgpsTheme } from '../src/theme/ThemeContext';

interface HealthData {
  service: string;
  status: string;
  environment: string;
  timestampUtc: string;
  displayTimezone: string;
  database: {
    connected: boolean;
    readyState: number;
    stateLabel: string;
  };
}

type ConnectionState =
  | { kind: 'loading' }
  | { kind: 'connected'; health: HealthData; checkedAtIst: string }
  | { kind: 'error'; message: string; checkedAtIst: string };

export default function FoundationScreen() {
  const { palette, resolvedScheme, preference, setPreference } = useChgpsTheme();
  const [conn, setConn] = useState<ConnectionState>({ kind: 'loading' });
  const apiRoot = getApiRootUrl(MOBILE_ENV.apiBaseUrl);

  const checkHealth = useCallback(async () => {
    setConn({ kind: 'loading' });
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    try {
      const response = await fetch(`${apiRoot}/health`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      const payload = (await response.json()) as {
        success?: boolean;
        data?: HealthData;
      };

      if (!response.ok || !payload.data) {
        setConn({
          kind: 'error',
          message: `API responded with HTTP ${response.status} (${payload.data?.database?.stateLabel ?? 'degraded'})`,
          checkedAtIst: formatIstDateTime(new Date()),
        });
        return;
      }

      setConn({
        kind: 'connected',
        health: payload.data,
        checkedAtIst: formatIstDateTime(new Date()),
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Connection timed out after 5s'
          : err instanceof Error
            ? err.message
            : 'Unable to reach backend API';
      setConn({
        kind: 'error',
        message: msg,
        checkedAtIst: formatIstDateTime(new Date()),
      });
    } finally {
      clearTimeout(timeoutId);
    }
  }, [apiRoot]);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  const cycleTheme = () => {
    if (preference === 'system') setPreference('dark');
    else if (preference === 'dark') setPreference('light');
    else setPreference('system');
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.canvas }]} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.container}>
        <View
          testID="chgps-foundation-card"
          style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
        >
          <Text style={[styles.badge, { color: palette.statusApproved }]}>
            PHASE 1 FOUNDATION READY
          </Text>
          <Text style={[styles.title, { color: palette.textPrimary }]}>
            College Hostel Gate Pass (CHGPS)
          </Text>
          <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
            Campus Slate &amp; Emerald Trust • Expo SDK 58 ({resolvedScheme.toUpperCase()})
          </Text>

          <View style={[styles.divider, { backgroundColor: palette.border }]} />

          <Text style={[styles.label, { color: palette.textSecondary }]}>Display Timezone</Text>
          <Text style={[styles.value, { color: palette.textPrimary }]}>
            {CHGPS_DISPLAY_TIMEZONE} ({formatIstDateTime(new Date())})
          </Text>

          <Text style={[styles.label, { color: palette.textSecondary }]}>
            Gate Pass FSM States ({PASS_STATUSES.length})
          </Text>
          <Text style={[styles.value, { color: palette.brandPrimary }]}>
            {PASS_STATUSES.join(' · ')}
          </Text>
        </View>

        <View
          testID="api-health-card"
          style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
        >
          <Text style={[styles.label, { color: palette.textSecondary, marginTop: 0 }]}>
            Backend API Connectivity
          </Text>
          <Text style={[styles.mono, { color: palette.textSecondary }]}>{apiRoot}/health</Text>

          {conn.kind === 'loading' && (
            <View testID="api-health-loading" style={styles.statusRow}>
              <ActivityIndicator size="small" color={palette.brandPrimary} />
              <Text style={[styles.value, { color: palette.textPrimary }]}>
                Checking API &amp; MongoDB health...
              </Text>
            </View>
          )}

          {conn.kind === 'connected' && (
            <View testID="api-health-connected" style={styles.statusBox}>
              <Text style={[styles.statusTitle, { color: palette.statusApproved }]}>
                Connected • {conn.health.service} ({conn.health.status.toUpperCase()})
              </Text>
              <Text style={[styles.value, { color: palette.textPrimary }]}>
                MongoDB: {conn.health.database.stateLabel} • Checked: {conn.checkedAtIst}
              </Text>
              <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
                Server UTC → IST: {formatIstDateTime(conn.health.timestampUtc)}
              </Text>
            </View>
          )}

          {conn.kind === 'error' && (
            <View testID="api-health-error" style={styles.statusBox}>
              <Text style={[styles.statusTitle, { color: palette.statusDanger }]}>
                API Unavailable
              </Text>
              <Text style={[styles.value, { color: palette.textPrimary }]}>{conn.message}</Text>
              <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
                Last attempt: {conn.checkedAtIst}
              </Text>
            </View>
          )}

          <View style={styles.actions}>
            <Pressable
              testID="retry-health-btn"
              accessibilityRole="button"
              accessibilityLabel="Retry backend health check"
              onPress={() => void checkHealth()}
              style={({ pressed }) => [
                styles.button,
                {
                  backgroundColor: palette.brandPrimary,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text style={[styles.buttonText, { color: palette.onBrandPrimary }]}>
                {conn.kind === 'loading' ? 'Checking...' : 'Check / Retry API'}
              </Text>
            </Pressable>

            <Pressable
              testID="toggle-theme-btn"
              accessibilityRole="button"
              accessibilityLabel="Switch theme preference"
              onPress={cycleTheme}
              style={({ pressed }) => [
                styles.buttonOutline,
                {
                  borderColor: palette.border,
                  backgroundColor: palette.elevated,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text style={[styles.buttonOutlineText, { color: palette.textPrimary }]}>
                Theme: {preference.toUpperCase()}
              </Text>
            </Pressable>

            <Pressable
              testID="open-system-btn"
              accessibilityRole="button"
              accessibilityLabel="Open System and Contracts screen"
              onPress={() => router.push('/system')}
              style={({ pressed }) => [
                styles.buttonOutline,
                {
                  borderColor: palette.border,
                  backgroundColor: palette.elevated,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text style={[styles.buttonOutlineText, { color: palette.brandPrimary }]}>
                View System &amp; Shared Contracts →
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  container: {
    padding: 20,
    gap: 16,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    gap: 8,
  },
  badge: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 14,
  },
  divider: {
    height: 1,
    marginVertical: 8,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    marginTop: 6,
  },
  value: {
    fontSize: 14,
    fontWeight: '500',
  },
  mono: {
    fontSize: 13,
    fontFamily: 'monospace',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  statusBox: {
    gap: 4,
    paddingVertical: 6,
  },
  statusTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  actions: {
    marginTop: 8,
    gap: 10,
  },
  button: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  buttonOutline: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  buttonOutlineText: {
    fontSize: 15,
    fontWeight: '600',
  },
});
