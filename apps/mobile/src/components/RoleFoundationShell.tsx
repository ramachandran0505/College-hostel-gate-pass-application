import { formatIstDateTime } from '@chgps/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiClientError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useChgpsTheme } from '../theme/ThemeContext';

export interface RoleFoundationShellProps {
  roleLabel: string;
  phaseNote: string;
}

export function RoleFoundationShell({ roleLabel, phaseNote }: RoleFoundationShellProps) {
  const { user, signOut, signOutAll, refreshProfile } = useAuth();
  const { palette, preference, setPreference } = useChgpsTheme();
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!user) {
    return null;
  }

  const cycleTheme = () => {
    if (preference === 'system') setPreference('dark');
    else if (preference === 'dark') setPreference('light');
    else setPreference('system');
  };

  const handleVerifySession = async () => {
    setBusyAction('verify');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await refreshProfile();
      setStatusMessage(
        `Session active (${updated.role}) • Verified at ${formatIstDateTime(new Date())}`,
      );
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Unable to verify active session',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogout = async () => {
    setBusyAction('logout');
    await signOut();
  };

  const handleLogoutAll = async () => {
    setBusyAction('logoutAll');
    setErrorMessage(null);
    try {
      await signOutAll();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Failed to revoke all sessions',
      );
      setBusyAction(null);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.canvas }]} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.container}>
        <View
          testID="role-foundation-card"
          style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
        >
          <Text testID="role-badge" style={[styles.badge, { color: palette.statusApproved }]}>
            {roleLabel} • PHASE 2 AUTH FOUNDATION
          </Text>
          <Text testID="user-fullname" style={[styles.title, { color: palette.textPrimary }]}>
            {user.fullName}
          </Text>
          <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
            {user.institutionalId} • {user.email}
          </Text>

          <View style={[styles.divider, { backgroundColor: palette.border }]} />

          {user.role === 'STUDENT' && (
            <View style={styles.scopeBlock}>
              <Text style={[styles.label, { color: palette.textSecondary }]}>
                Active Hostel Allocation
              </Text>
              <Text style={[styles.value, { color: palette.textPrimary }]}>
                {user.activeAllocation
                  ? `${user.activeAllocation.hostelName} (${user.activeAllocation.hostelCode}) • Block ${user.activeAllocation.blockCode}, Room ${user.activeAllocation.roomNumber}`
                  : 'No active hostel allocation'}
              </Text>
            </View>
          )}

          {user.role === 'WARDEN' && (
            <View style={styles.scopeBlock}>
              <Text style={[styles.label, { color: palette.textSecondary }]}>
                Assigned Hostels ({user.assignedHostels?.length ?? 0})
              </Text>
              <Text style={[styles.value, { color: palette.textPrimary }]}>
                {user.assignedHostels && user.assignedHostels.length > 0
                  ? user.assignedHostels
                      .map((h) => `${h.hostelName} (${h.hostelCode})${h.isPrimary ? ' ★' : ''}`)
                      .join('\n')
                  : 'No active hostel assignments'}
              </Text>
            </View>
          )}

          {user.role === 'SECURITY_GUARD' && (
            <View style={styles.scopeBlock}>
              <Text style={[styles.label, { color: palette.textSecondary }]}>
                Verification Authority
              </Text>
              <Text style={[styles.value, { color: palette.textPrimary }]}>
                Campus-wide gate verification with mandatory gateId attribution
              </Text>
            </View>
          )}

          {user.role === 'ADMIN' && (
            <View style={styles.scopeBlock}>
              <Text style={[styles.label, { color: palette.textSecondary }]}>
                Administrative Scope
              </Text>
              <Text style={[styles.value, { color: palette.textPrimary }]}>
                Campus-wide provisioning, hostel/room allocations, rules, and audit governance
              </Text>
            </View>
          )}

          <Text style={[styles.note, { color: palette.textSecondary }]}>{phaseNote}</Text>
        </View>

        <View
          style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
        >
          <Text style={[styles.label, { color: palette.textSecondary, marginTop: 0 }]}>
            Session &amp; Security Controls
          </Text>

          {statusMessage ? (
            <Text
              testID="session-status-msg"
              style={[styles.value, { color: palette.statusApproved }]}
            >
              {statusMessage}
            </Text>
          ) : null}

          {errorMessage ? (
            <Text
              testID="session-error-msg"
              style={[styles.value, { color: palette.statusDanger }]}
            >
              {errorMessage}
            </Text>
          ) : null}

          <Pressable
            testID="verify-session-btn"
            accessibilityRole="button"
            accessibilityLabel="Verify active session with backend"
            disabled={busyAction !== null}
            onPress={() => void handleVerifySession()}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: palette.brandPrimary, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            {busyAction === 'verify' ? (
              <ActivityIndicator color={palette.onBrandPrimary} />
            ) : (
              <Text style={[styles.buttonText, { color: palette.onBrandPrimary }]}>
                Verify Active Session (/auth/me)
              </Text>
            )}
          </Pressable>

          <Pressable
            testID="change-password-nav-btn"
            accessibilityRole="button"
            accessibilityLabel="Open change password screen"
            disabled={busyAction !== null}
            onPress={() => router.push('/(auth)/change-password')}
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
              Change Password
            </Text>
          </Pressable>

          <Pressable
            testID="toggle-theme-btn"
            accessibilityRole="button"
            accessibilityLabel="Switch Light or Dark theme"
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
            testID="logout-btn"
            accessibilityRole="button"
            accessibilityLabel="Sign out of this device"
            disabled={busyAction !== null}
            onPress={() => void handleLogout()}
            style={({ pressed }) => [
              styles.buttonOutline,
              {
                borderColor: palette.border,
                backgroundColor: palette.elevated,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={[styles.buttonOutlineText, { color: palette.statusDanger }]}>
              {busyAction === 'logout' ? 'Signing out...' : 'Sign Out'}
            </Text>
          </Pressable>

          <Pressable
            testID="logout-all-btn"
            accessibilityRole="button"
            accessibilityLabel="Sign out of all devices"
            disabled={busyAction !== null}
            onPress={() => void handleLogoutAll()}
            style={({ pressed }) => [
              styles.buttonOutline,
              {
                borderColor: palette.statusDanger,
                backgroundColor: palette.surface,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={[styles.buttonOutlineText, { color: palette.statusDanger }]}>
              {busyAction === 'logoutAll' ? 'Revoking sessions...' : 'Sign Out All Devices'}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { padding: 20, gap: 16 },
  card: { borderRadius: 16, borderWidth: 1, padding: 20, gap: 10 },
  badge: { fontSize: 12, fontWeight: '700', letterSpacing: 0.7 },
  title: { fontSize: 22, fontWeight: '700' },
  subtitle: { fontSize: 14 },
  divider: { height: 1, marginVertical: 4 },
  scopeBlock: { gap: 4 },
  label: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', marginTop: 4 },
  value: { fontSize: 14, fontWeight: '500', lineHeight: 20 },
  note: { fontSize: 13, marginTop: 6, lineHeight: 19 },
  button: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  buttonText: { fontSize: 15, fontWeight: '700' },
  buttonOutline: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  buttonOutlineText: { fontSize: 15, fontWeight: '600' },
});
