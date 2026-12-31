import { ACTIVE_PASS_STATUSES, formatIstDateTime, type GatePassDto } from '@chgps/shared';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { ApiClientError, gatePassApi, type GatePassRuleDto } from '../../src/api/client';
import { useAuth } from '../../src/auth/AuthContext';
import {
  getCachedPassesForUser,
  syncAuthorizedPassCacheForUser,
  type CachedAuthorizedPass,
} from '../../src/auth/qrCache';
import {
  EmptyState,
  LoadingState,
  PassStatusBadge,
  PrimaryButton,
  ScreenScrollContainer,
  StateBanner,
  SurfaceCard,
} from '../../src/components/ui/Primitives';
import { useRealtime } from '../../src/realtime/RealtimeContext';
import { useChgpsTheme } from '../../src/theme/ThemeContext';
import { SPACING } from '../../src/theme/tokens';

export default function StudentHomeScreen() {
  const router = useRouter();
  const { user, refreshProfile } = useAuth();
  const userId = user?.id ?? null;
  const { palette } = useChgpsTheme();
  const { realtimeTick } = useRealtime();

  const [passes, setPasses] = useState<GatePassDto[]>([]);
  const [rule, setRule] = useState<GatePassRuleDto | null>(null);
  const [cachedPasses, setCachedPasses] = useState<CachedAuthorizedPass[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineError, setOfflineError] = useState<string | null>(null);

  const loadDashboard = useCallback(
    async (isRefresh = false) => {
      if (!userId) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setOfflineError(null);

      try {
        const [passRes, ruleRes] = await Promise.all([
          gatePassApi.listMyPasses({ page: 1, limit: 10 }),
          gatePassApi.getApplicableRule(),
          isRefresh ? refreshProfile().catch(() => undefined) : Promise.resolve(),
        ]);
        const list = passRes.data.gatePasses;
        setPasses(list);
        setRule(ruleRes.rule);
        const updatedCache = await syncAuthorizedPassCacheForUser(userId, list);
        setCachedPasses(updatedCache);
      } catch (err: unknown) {
        const localCached = await getCachedPassesForUser(userId);
        setCachedPasses(localCached);
        setOfflineError(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to reach server. Offline mode active.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [userId, refreshProfile],
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard, realtimeTick]);

  if (!user) return null;

  const activePass = passes.find((p) => ACTIVE_PASS_STATUSES.includes(p.status)) ?? null;
  const fallbackCachedPass = !activePass && offlineError ? (cachedPasses[0] ?? null) : null;

  return (
    <ScreenScrollContainer
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void loadDashboard(true)} />
      }
    >
      <SurfaceCard testID="student-allocation-card">
        <Text style={[styles.eyebrow, { color: palette.statusApproved }]}>STUDENT PORTAL</Text>
        <Text testID="user-fullname" style={[styles.title, { color: palette.textPrimary }]}>
          {user.fullName}
        </Text>
        <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
          {user.institutionalId} • {user.email}
        </Text>
        <View style={[styles.divider, { backgroundColor: palette.border }]} />
        <Text style={[styles.metaLabel, { color: palette.textSecondary }]}>HOSTEL ALLOCATION</Text>
        <Text style={[styles.allocationText, { color: palette.textPrimary }]}>
          {user.activeAllocation
            ? `${user.activeAllocation.hostelName} (${user.activeAllocation.hostelCode}) • Block ${user.activeAllocation.blockCode}, Room ${user.activeAllocation.roomNumber}`
            : 'No active hostel room allocation. Contact Hostel Admin.'}
        </Text>
      </SurfaceCard>

      {offlineError ? (
        <StateBanner
          tone="offline"
          message={
            cachedPasses.length > 0
              ? `${offlineError} Showing securely cached pass (${formatIstDateTime(cachedPasses[0]!.cachedAt)}).`
              : offlineError
          }
          actionLabel="Retry Sync"
          onAction={() => void loadDashboard(true)}
          testID="student-offline-banner"
        />
      ) : null}

      {loading ? (
        <LoadingState message="Syncing your active gate passes..." />
      ) : activePass ? (
        <SurfaceCard testID="student-active-pass-card">
          <View style={styles.rowBetween}>
            <Text style={[styles.passCode, { color: palette.textPrimary }]}>
              {activePass.passCode}
            </Text>
            <PassStatusBadge
              status={activePass.status}
              passType={activePass.passType}
              isLateReturn={activePass.isLateReturn}
              lateByMinutes={activePass.lateByMinutes}
            />
          </View>
          <Text style={[styles.destText, { color: palette.textPrimary }]}>
            {activePass.destination}
          </Text>
          <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
            Out: {formatIstDateTime(activePass.plannedOutAt)}
          </Text>
          <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
            Return: {formatIstDateTime(activePass.plannedReturnAt)}
          </Text>
          <View style={{ marginTop: SPACING.sm }}>
            <PrimaryButton
              label={
                activePass.qrToken
                  ? activePass.status === 'APPROVED'
                    ? 'Show Exit QR Pass'
                    : 'Show Return QR Pass'
                  : 'View Pass Details'
              }
              icon={activePass.qrToken ? 'qr-code' : 'eye-outline'}
              variant={activePass.qrToken ? 'approved' : 'primary'}
              onPress={() => router.push(`/(student)/passes/${activePass.id}` as never)}
              testID="student-view-active-pass-btn"
            />
          </View>
        </SurfaceCard>
      ) : fallbackCachedPass ? (
        <SurfaceCard testID="student-cached-pass-card">
          <View style={styles.rowBetween}>
            <Text style={[styles.passCode, { color: palette.textPrimary }]}>
              {fallbackCachedPass.passCode}
            </Text>
            <PassStatusBadge
              status={fallbackCachedPass.status}
              passType={fallbackCachedPass.passType}
            />
          </View>
          <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
            Last synced: {formatIstDateTime(fallbackCachedPass.cachedAt)}
          </Text>
          <PrimaryButton
            label="Open Cached Offline QR Pass"
            icon="qr-code"
            variant="approved"
            onPress={() => router.push(`/(student)/passes/${fallbackCachedPass.passId}` as never)}
            testID="student-open-cached-qr-btn"
          />
        </SurfaceCard>
      ) : (
        <EmptyState
          icon="ticket-outline"
          title="No Active Gate Pass"
          description="Submit an Outing, Leave, or Emergency gate pass request when you need to leave campus."
        />
      )}

      <PrimaryButton
        label="New Gate Pass Request"
        icon="add-circle"
        onPress={() => router.push('/(student)/request')}
        disabled={!user.activeAllocation}
        testID="student-new-request-cta"
      />

      {rule ? (
        <SurfaceCard testID="student-rules-card">
          <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
            Applicable Hostel Rules (IST)
          </Text>
          <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
            Curfew Hours: {rule.curfewStartTime} – {rule.curfewEndTime} IST
          </Text>
          <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
            Limits: Max Outing {rule.maxOutingHours}h • Max Leave {rule.maxLeaveDays}d • Active Cap:{' '}
            {rule.maxActivePassesPerStudent}
          </Text>
          <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
            Emergency bypass curfew:{' '}
            {rule.allowStudentEmergencyBypassCurfew
              ? 'Permitted (Warden approval still mandatory)'
              : 'Restricted'}
          </Text>
          {rule.blackoutDates.length > 0 ? (
            <Text style={[styles.subtitle, { color: palette.statusPending }]}>
              Active blackout windows configured: {rule.blackoutDates.length}
            </Text>
          ) : null}
        </SurfaceCard>
      ) : null}
    </ScreenScrollContainer>
  );
}

const styles = StyleSheet.create({
  eyebrow: { fontSize: 12, fontWeight: '800', letterSpacing: 0.7 },
  title: { fontSize: 22, fontWeight: '800' },
  subtitle: { fontSize: 13, lineHeight: 19 },
  divider: { height: 1, marginVertical: SPACING.xs },
  metaLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  allocationText: { fontSize: 14, fontWeight: '600', lineHeight: 20 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  passCode: { fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
  destText: { fontSize: 15, fontWeight: '700' },
  sectionTitle: { fontSize: 15, fontWeight: '800' },
});
