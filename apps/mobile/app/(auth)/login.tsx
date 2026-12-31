import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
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
import { ApiClientError, checkApiHealth } from '../../src/api/client';
import { useAuth } from '../../src/auth/AuthContext';
import { useResponsiveLayout } from '../../src/hooks/useResponsiveLayout';
import { useChgpsTheme } from '../../src/theme/ThemeContext';

export default function LoginScreen() {
  const { signIn, sessionNotice, clearSessionNotice } = useAuth();
  const { palette, resolvedScheme, preference, setPreference } = useChgpsTheme();
  const { contentMaxWidth } = useResponsiveLayout();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [healthState, setHealthState] = useState<{
    checking: boolean;
    ok: boolean;
    label: string;
  }>({ checking: true, ok: false, label: 'Checking server...' });

  const probeHealth = useCallback(async () => {
    setHealthState({ checking: true, ok: false, label: 'Checking server...' });
    const res = await checkApiHealth();
    if (res.ok) {
      setHealthState({
        checking: false,
        ok: true,
        label: `API Online (${res.databaseState ?? 'connected'})`,
      });
    } else {
      setHealthState({
        checking: false,
        ok: false,
        label: res.error ?? 'API Unavailable',
      });
    }
  }, []);

  useEffect(() => {
    void probeHealth();
  }, [probeHealth]);

  const cycleTheme = () => {
    if (preference === 'system') setPreference('dark');
    else if (preference === 'dark') setPreference('light');
    else setPreference('system');
  };

  const handleSubmit = async () => {
    clearSessionNotice();
    const trimmedId = identifier.trim();
    if (trimmedId.length < 2 || password.length < 8) {
      setErrorMessage('Enter your institutional ID/email and password (min 8 characters).');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      await signIn(trimmedId, password);
    } catch (err: unknown) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Unable to sign in. Please check your connection and retry.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.canvas }]} edges={['bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View
            style={[
              styles.card,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                width: '100%',
                maxWidth: contentMaxWidth,
                alignSelf: 'center',
              },
            ]}
          >
            <View style={styles.brandRow}>
              <View style={[styles.brandMark, { backgroundColor: palette.brandSoft }]}>
                <Ionicons name="shield-checkmark" size={20} color={palette.brandPrimary} />
              </View>
              <Text style={[styles.badge, { color: palette.statusApproved }]}>
                CAMPUS GATE PASS • {resolvedScheme.toUpperCase()}
              </Text>
            </View>
            <Text style={[styles.title, { color: palette.textPrimary }]}>CHGPS Sign In</Text>
            <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
              Sign in with your Admin-provisioned institutional ID or college email.
            </Text>

            {sessionNotice ? (
              <View
                testID="session-notice-banner"
                style={[
                  styles.banner,
                  { backgroundColor: palette.elevated, borderColor: palette.statusPending },
                ]}
              >
                <Text style={[styles.bannerText, { color: palette.statusPending }]}>
                  {sessionNotice}
                </Text>
              </View>
            ) : null}

            {errorMessage ? (
              <View
                testID="login-error-banner"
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

            <Text style={[styles.label, { color: palette.textSecondary }]}>
              Institutional ID or Email
            </Text>
            <TextInput
              testID="login-identifier-input"
              accessibilityLabel="Institutional ID or Email"
              value={identifier}
              onChangeText={setIdentifier}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              placeholder="e.g. STU202601 or student@college.edu"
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

            <Text style={[styles.label, { color: palette.textSecondary }]}>Password</Text>
            <TextInput
              testID="login-password-input"
              accessibilityLabel="Password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              placeholder="Enter password"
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
              testID="toggle-password-btn"
              accessibilityRole="button"
              accessibilityLabel="Toggle password visibility"
              onPress={() => setShowPassword((prev) => !prev)}
              style={styles.inlineToggle}
            >
              <Text style={[styles.inlineToggleText, { color: palette.brandPrimary }]}>
                {showPassword ? 'Hide password' : 'Show password'}
              </Text>
            </Pressable>

            <Pressable
              testID="login-submit-btn"
              accessibilityRole="button"
              accessibilityLabel="Sign in to CHGPS"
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
                <Text style={[styles.buttonText, { color: palette.onBrandPrimary }]}>Sign In</Text>
              )}
            </Pressable>
          </View>

          <View
            style={[
              styles.card,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                width: '100%',
                maxWidth: contentMaxWidth,
                alignSelf: 'center',
              },
            ]}
          >
            <Text style={[styles.label, { color: palette.textSecondary, marginTop: 0 }]}>
              Connection &amp; Theme
            </Text>
            <Text
              testID="login-health-status"
              style={[
                styles.value,
                { color: healthState.ok ? palette.statusApproved : palette.statusDanger },
              ]}
            >
              {healthState.label}
            </Text>
            <View style={styles.rowActions}>
              <Pressable
                testID="retry-health-btn"
                accessibilityRole="button"
                accessibilityLabel="Retry server connectivity check"
                onPress={() => void probeHealth()}
                style={[
                  styles.buttonOutline,
                  { borderColor: palette.border, backgroundColor: palette.elevated, flex: 1 },
                ]}
              >
                <Text style={[styles.buttonOutlineText, { color: palette.textPrimary }]}>
                  {healthState.checking ? 'Checking...' : 'Retry API'}
                </Text>
              </Pressable>
              <Pressable
                testID="toggle-theme-btn"
                accessibilityRole="button"
                accessibilityLabel="Switch Light or Dark theme"
                onPress={cycleTheme}
                style={[
                  styles.buttonOutline,
                  { borderColor: palette.border, backgroundColor: palette.elevated, flex: 1 },
                ]}
              >
                <Text style={[styles.buttonOutlineText, { color: palette.textPrimary }]}>
                  Theme: {preference.toUpperCase()}
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  container: { padding: 20, gap: 16 },
  card: { borderRadius: 16, borderWidth: 1, padding: 20, gap: 10 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: { fontSize: 12, fontWeight: '700', letterSpacing: 0.7, flex: 1, flexShrink: 1 },
  title: { fontSize: 24, fontWeight: '700' },
  subtitle: { fontSize: 14, lineHeight: 20 },
  banner: { borderRadius: 10, borderWidth: 1, padding: 12 },
  bannerText: { fontSize: 13, fontWeight: '600', lineHeight: 18 },
  label: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', marginTop: 6 },
  value: { fontSize: 14, fontWeight: '600' },
  input: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  inlineToggle: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  inlineToggleText: { fontSize: 14, fontWeight: '600' },
  button: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  buttonText: { fontSize: 15, fontWeight: '700' },
  rowActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  buttonOutline: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  buttonOutlineText: { fontSize: 14, fontWeight: '600' },
});
