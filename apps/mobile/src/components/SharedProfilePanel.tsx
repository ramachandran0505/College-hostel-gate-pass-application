import { formatIstDateTime } from '@chgps/shared';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ApiClientError, meApi } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useRealtime } from '../realtime/RealtimeContext';
import { useChgpsTheme } from '../theme/ThemeContext';
import { SPACING } from '../theme/tokens';
import {
  ChipButton,
  ConfirmDialog,
  FormField,
  PrimaryButton,
  ScreenScrollContainer,
  StateBanner,
  SurfaceCard,
} from './ui/Primitives';

export function SharedProfilePanel() {
  const router = useRouter();
  const { user, refreshProfile, signOut, signOutAll } = useAuth();
  const { palette, preference, setPreference } = useChgpsTheme();
  const {
    socketConnected,
    unreadCount,
    pushEnabled,
    pushStatusNote,
    enablePushNotifications,
    disablePushNotifications,
  } = useRealtime();

  const [phone, setPhone] = useState(user?.phone ?? '');
  const [ecName, setEcName] = useState('');
  const [ecPhone, setEcPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [confirmAllVisible, setConfirmAllVisible] = useState(false);
  const [banner, setBanner] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (user?.phone) {
      setPhone(user.phone);
    }
  }, [user?.phone]);

  if (!user) return null;

  const handleSaveContacts = async () => {
    setSaving(true);
    setBanner(null);
    try {
      const payload: {
        phone?: string;
        emergencyContactName?: string;
        emergencyContactPhone?: string;
      } = {};
      if (phone.trim()) payload.phone = phone.trim();
      if (user.role === 'STUDENT') {
        if (ecName.trim()) payload.emergencyContactName = ecName.trim();
        if (ecPhone.trim()) payload.emergencyContactPhone = ecPhone.trim();
      }
      await meApi.updateProfile(payload);
      await refreshProfile();
      setBanner({
        tone: 'success',
        text: `Contact details updated at ${formatIstDateTime(new Date())}.`,
      });
    } catch (err: unknown) {
      setBanner({
        tone: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to save contact details',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    await signOut();
  };

  const handleSignOutAll = async () => {
    setSigningOut(true);
    setConfirmAllVisible(false);
    await signOutAll();
  };

  return (
    <ScreenScrollContainer>
      <SurfaceCard testID="profile-identity-card">
        <Text style={[styles.eyebrow, { color: palette.statusApproved }]}>{user.role} ACCOUNT</Text>
        <Text style={[styles.name, { color: palette.textPrimary }]}>{user.fullName}</Text>
        <Text style={[styles.meta, { color: palette.textSecondary }]}>
          {user.institutionalId} • {user.email}
        </Text>
        {user.department ? (
          <Text style={[styles.meta, { color: palette.textSecondary }]}>
            Department: {user.department}
          </Text>
        ) : null}

        <View style={[styles.divider, { backgroundColor: palette.border }]} />

        {user.role === 'STUDENT' ? (
          <Text style={[styles.scopeText, { color: palette.textPrimary }]}>
            {user.activeAllocation
              ? `${user.activeAllocation.hostelName} (${user.activeAllocation.hostelCode}) • Block ${user.activeAllocation.blockCode}, Room ${user.activeAllocation.roomNumber}`
              : 'No active hostel room allocation'}
          </Text>
        ) : null}

        {user.role === 'WARDEN' ? (
          <Text style={[styles.scopeText, { color: palette.textPrimary }]}>
            {user.assignedHostels && user.assignedHostels.length > 0
              ? `Assigned: ${user.assignedHostels.map((h) => `${h.hostelCode}${h.isPrimary ? ' (Primary)' : ''}`).join(', ')}`
              : 'No active hostel assignments'}
          </Text>
        ) : null}

        {user.role === 'SECURITY_GUARD' ? (
          <Text style={[styles.scopeText, { color: palette.textPrimary }]}>
            Scope: Campus-wide gate verification (`gateId` attribution enabled)
          </Text>
        ) : null}

        <Text style={[styles.meta, { color: palette.textSecondary }]}>
          Realtime channel: {socketConnected ? 'Connected' : 'Reconnecting / Offline'}
        </Text>
      </SurfaceCard>

      {banner ? <StateBanner tone={banner.tone} message={banner.text} /> : null}

      <SurfaceCard>
        <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Contact Settings</Text>
        <FormField
          label="Phone Number"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          placeholder="+919876543210"
          testID="profile-phone-input"
        />
        {user.role === 'STUDENT' ? (
          <>
            <FormField
              label="Update Emergency Contact Name (Optional)"
              value={ecName}
              onChangeText={setEcName}
              placeholder="Parent / Guardian name"
              testID="profile-ec-name-input"
            />
            <FormField
              label="Update Emergency Contact Phone (Optional)"
              value={ecPhone}
              onChangeText={setEcPhone}
              keyboardType="phone-pad"
              placeholder="+919876543211"
              testID="profile-ec-phone-input"
            />
          </>
        ) : null}
        <PrimaryButton
          label="Save Contact Details"
          onPress={handleSaveContacts}
          loading={saving}
          testID="profile-save-btn"
        />
      </SurfaceCard>

      <SurfaceCard>
        <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
          Notifications &amp; Appearance
        </Text>
        <PrimaryButton
          label={`Open Notification Inbox (${unreadCount} unread)`}
          onPress={() => router.push('/inbox')}
          variant="secondary"
          icon="notifications-outline"
          testID="profile-open-inbox-btn"
        />
        <PrimaryButton
          label={pushEnabled ? 'Disable Push Notifications' : 'Enable Push Notifications'}
          onPress={() =>
            void (pushEnabled ? disablePushNotifications() : enablePushNotifications())
          }
          variant={pushEnabled ? 'secondary' : 'approved'}
          icon={pushEnabled ? 'notifications-off-outline' : 'notifications'}
          testID="profile-push-toggle-btn"
        />
        {pushStatusNote ? <StateBanner tone="info" message={pushStatusNote} /> : null}

        <Text style={[styles.themeLabel, { color: palette.textSecondary }]}>THEME MODE</Text>
        <View style={styles.chipRow}>
          {(['system', 'light', 'dark'] as const).map((mode) => (
            <ChipButton
              key={mode}
              label={mode.toUpperCase()}
              selected={preference === mode}
              onPress={() => setPreference(mode)}
              testID={`theme-chip-${mode}`}
            />
          ))}
        </View>
      </SurfaceCard>

      <SurfaceCard>
        <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
          Security &amp; Session
        </Text>
        <PrimaryButton
          label="Change Password"
          onPress={() => router.push('/(auth)/change-password')}
          variant="secondary"
          icon="key-outline"
          testID="change-password-nav-btn"
        />
        <PrimaryButton
          label="Sign Out"
          onPress={handleSignOut}
          loading={signingOut}
          variant="secondary"
          icon="log-out-outline"
          testID="logout-btn"
        />
        <PrimaryButton
          label="Sign Out All Devices"
          onPress={() => setConfirmAllVisible(true)}
          disabled={signingOut}
          variant="danger"
          icon="shield-outline"
          testID="logout-all-btn"
        />
      </SurfaceCard>

      <ConfirmDialog
        visible={confirmAllVisible}
        title="Revoke All Active Sessions?"
        message="This will sign out all devices immediately and clear cached offline gate pass QR tokens on this phone."
        confirmLabel="Revoke All"
        busy={signingOut}
        onCancel={() => setConfirmAllVisible(false)}
        onConfirm={() => void handleSignOutAll()}
      />
    </ScreenScrollContainer>
  );
}

const styles = StyleSheet.create({
  eyebrow: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  name: {
    fontSize: 22,
    fontWeight: '800',
  },
  meta: {
    fontSize: 13,
  },
  divider: {
    height: 1,
    marginVertical: SPACING.xs,
  },
  scopeText: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  themeLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginTop: SPACING.xs,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
});
