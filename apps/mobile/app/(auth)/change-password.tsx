import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiClientError } from '../../src/api/client';
import { getHomeRouteForRole, useAuth } from '../../src/auth/AuthContext';
import { useResponsiveLayout } from '../../src/hooks/useResponsiveLayout';
import { useChgpsTheme } from '../../src/theme/ThemeContext';

export default function ChangePasswordScreen() {
  const router = useRouter();
  const { user, submitPasswordChange, signOut } = useAuth();
  const { palette } = useChgpsTheme();
  const { contentMaxWidth, isCompact } = useResponsiveLayout();
  const horizontalPadding = isCompact ? 12 : 20;

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!user) {
    return null;
  }

  const handleSubmit = async () => {
    if (newPassword !== confirmPassword) {
      setErrorMessage('New password and confirmation do not match.');
      return;
    }
    if (newPassword.length < 8) {
      setErrorMessage('New password must be at least 8 characters with upper, lower, and digit.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const updatedUser = await submitPasswordChange(currentPassword, newPassword);
      router.replace(getHomeRouteForRole(updatedUser.role));
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Unable to update password. Retry.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.canvas }]} edges={['bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.container,
            {
              paddingHorizontal: horizontalPadding,
              width: '100%',
              maxWidth: contentMaxWidth,
              alignSelf: 'center',
            },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View
            style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Text style={[styles.badge, { color: palette.statusPending }]}>
              {user.mustChangePassword ? 'FORCED PASSWORD UPDATE' : 'PASSWORD SECURITY'}
            </Text>
            <Text style={[styles.title, { color: palette.textPrimary }]}>Change Password</Text>
            <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
              {user.mustChangePassword
                ? 'Your temporary password must be replaced before accessing CHGPS features.'
                : 'Updating your password revokes active sessions on other devices.'}
            </Text>

            {errorMessage ? (
              <View
                testID="change-password-error"
                style={[
                  styles.banner,
                  { backgroundColor: palette.elevated, borderColor: palette.statusDanger },
                ]}
              >
                <Text style={[styles.bannerText, { color: palette.statusDanger }]}>
                  {errorMessage}
                </Text>
              </View>
            ) : null}

            <Text style={[styles.label, { color: palette.textSecondary }]}>Current Password</Text>
            <TextInput
              testID="current-password-input"
              value={currentPassword}
              onChangeText={setCurrentPassword}
              secureTextEntry
              autoCapitalize="none"
              placeholder="Enter current password"
              placeholderTextColor={palette.textSecondary}
              style={[
                styles.input,
                {
                  color: palette.textPrimary,
                  backgroundColor: palette.elevated,
                  borderColor: palette.border,
                },
              ]}
            />

            <Text style={[styles.label, { color: palette.textSecondary }]}>New Password</Text>
            <TextInput
              testID="new-password-input"
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
              autoCapitalize="none"
              placeholder="Min 8 chars, upper, lower, digit"
              placeholderTextColor={palette.textSecondary}
              style={[
                styles.input,
                {
                  color: palette.textPrimary,
                  backgroundColor: palette.elevated,
                  borderColor: palette.border,
                },
              ]}
            />

            <Text style={[styles.label, { color: palette.textSecondary }]}>
              Confirm New Password
            </Text>
            <TextInput
              testID="confirm-password-input"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
              autoCapitalize="none"
              placeholder="Re-enter new password"
              placeholderTextColor={palette.textSecondary}
              style={[
                styles.input,
                {
                  color: palette.textPrimary,
                  backgroundColor: palette.elevated,
                  borderColor: palette.border,
                },
              ]}
            />

            <Pressable
              testID="change-password-submit-btn"
              accessibilityRole="button"
              accessibilityLabel="Save new password"
              disabled={submitting}
              onPress={() => void handleSubmit()}
              style={({ pressed }) => [
                styles.button,
                {
                  backgroundColor: palette.brandPrimary,
                  opacity: pressed || submitting ? 0.85 : 1,
                },
              ]}
            >
              {submitting ? (
                <ActivityIndicator color={palette.onBrandPrimary} />
              ) : (
                <Text style={[styles.buttonText, { color: palette.onBrandPrimary }]}>
                  Update Password
                </Text>
              )}
            </Pressable>

            {user.mustChangePassword ? (
              <Pressable
                testID="forced-logout-btn"
                accessibilityRole="button"
                onPress={() => void signOut()}
                style={[
                  styles.buttonOutline,
                  { borderColor: palette.border, backgroundColor: palette.elevated },
                ]}
              >
                <Text style={[styles.buttonOutlineText, { color: palette.statusDanger }]}>
                  Sign Out Instead
                </Text>
              </Pressable>
            ) : (
              <Pressable
                testID="cancel-password-change-btn"
                accessibilityRole="button"
                onPress={() => router.back()}
                style={[
                  styles.buttonOutline,
                  { borderColor: palette.border, backgroundColor: palette.elevated },
                ]}
              >
                <Text style={[styles.buttonOutlineText, { color: palette.textPrimary }]}>
                  Cancel
                </Text>
              </Pressable>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { padding: 20, gap: 16 },
  card: { borderRadius: 16, borderWidth: 1, padding: 20, gap: 10 },
  badge: { fontSize: 12, fontWeight: '700', letterSpacing: 0.7 },
  title: { fontSize: 22, fontWeight: '700' },
  subtitle: { fontSize: 14, lineHeight: 20 },
  banner: { borderRadius: 10, borderWidth: 1, padding: 12 },
  bannerText: { fontSize: 13, fontWeight: '600' },
  label: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', marginTop: 6 },
  input: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  button: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 6,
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
