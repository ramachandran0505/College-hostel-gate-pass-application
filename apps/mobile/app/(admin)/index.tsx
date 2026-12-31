import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { adminApi, ApiClientError, type AdminReportSummaryDto } from '../../src/api/client';
import { useAuth } from '../../src/auth/AuthContext';
import {
  LoadingState,
  PrimaryButton,
  ScreenScrollContainer,
  StateBanner,
  SurfaceCard,
} from '../../src/components/ui/Primitives';
import { useResponsiveLayout } from '../../src/hooks/useResponsiveLayout';
import { useRealtime } from '../../src/realtime/RealtimeContext';
import { useChgpsTheme } from '../../src/theme/ThemeContext';
import { SPACING } from '../../src/theme/tokens';

export default function AdminOverviewScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { palette } = useChgpsTheme();
  const { columns } = useResponsiveLayout();
  const { realtimeTick } = useRealtime();

  const [summary, setSummary] = useState<AdminReportSummaryDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getSummaryReport();
      setSummary(res.summary);
    } catch (err: unknown) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load admin summary');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, realtimeTick]);

  const statusEntries = Object.entries(summary?.passesByStatus ?? {});
  const maxStatusCount = Math.max(1, ...statusEntries.map(([, c]) => c));

  const outsideCount =
    (summary?.passesByStatus.CHECKED_OUT ?? 0) + (summary?.passesByStatus.OVERDUE ?? 0);

  return (
    <ScreenScrollContainer
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void loadSummary(true)} />
      }
    >
      <SurfaceCard testID="admin-header-card">
        <Text style={[styles.eyebrow, { color: palette.statusApproved }]}>
          CAMPUS ADMINISTRATION
        </Text>
        <Text testID="user-fullname" style={[styles.title, { color: palette.textPrimary }]}>
          {user?.fullName}
        </Text>
        <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
          {user?.institutionalId} • {user?.email}
        </Text>
      </SurfaceCard>

      {error ? (
        <StateBanner
          tone="error"
          message={error}
          actionLabel="Retry"
          onAction={() => void loadSummary()}
        />
      ) : null}

      {loading && !summary ? (
        <LoadingState message="Loading campus metrics..." />
      ) : summary ? (
        <>
          <View style={columns === 2 ? styles.gridRow : styles.gridCol}>
            <View style={{ flex: 1 }}>
              <SurfaceCard testID="admin-metric-students">
                <Text style={[styles.metricLabel, { color: palette.textSecondary }]}>
                  ACTIVE STUDENTS / ALLOCATED
                </Text>
                <Text style={[styles.metricNum, { color: palette.textPrimary }]}>
                  {summary.activeUsersByRole.STUDENT ?? 0} / {summary.activeStudentAllocations}
                </Text>
              </SurfaceCard>
            </View>
            <View style={{ flex: 1 }}>
              <SurfaceCard testID="admin-metric-outside">
                <Text style={[styles.metricLabel, { color: palette.textSecondary }]}>
                  OUTSIDE NOW / LATE RETURNS
                </Text>
                <Text style={[styles.metricNum, { color: palette.statusOut }]}>
                  {outsideCount} / {summary.lateReturnCount}
                </Text>
              </SurfaceCard>
            </View>
          </View>

          <SurfaceCard testID="admin-occupancy-chart">
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
              Hostel Bed Occupancy
            </Text>
            {summary.occupancyByHostel.length === 0 ? (
              <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
                No hostels configured yet.
              </Text>
            ) : (
              summary.occupancyByHostel.map((h) => {
                const pct =
                  h.totalCapacity > 0
                    ? Math.min(100, Math.round((h.occupiedBeds / h.totalCapacity) * 100))
                    : 0;
                return (
                  <View key={h.hostelId} style={styles.barItem}>
                    <View style={styles.barHeader}>
                      <Text style={[styles.barLabel, { color: palette.textPrimary }]}>
                        {h.hostelCode} — {h.hostelName}
                      </Text>
                      <Text style={[styles.barValue, { color: palette.textSecondary }]}>
                        {h.occupiedBeds}/{h.totalCapacity} ({pct}%)
                      </Text>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: palette.elevated }]}>
                      <View
                        style={[
                          styles.barFill,
                          { width: `${pct}%`, backgroundColor: palette.statusApproved },
                        ]}
                      />
                    </View>
                  </View>
                );
              })
            )}
          </SurfaceCard>

          <SurfaceCard testID="admin-pass-status-chart">
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
              Gate Passes by Status
            </Text>
            {statusEntries.length === 0 ? (
              <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
                No gate passes recorded yet.
              </Text>
            ) : (
              statusEntries.map(([status, count]) => {
                const pct = Math.max(4, Math.round((count / maxStatusCount) * 100));
                return (
                  <View key={status} style={styles.barItem}>
                    <View style={styles.barHeader}>
                      <Text style={[styles.barLabel, { color: palette.textPrimary }]}>
                        {status}
                      </Text>
                      <Text style={[styles.barValue, { color: palette.textSecondary }]}>
                        {count}
                      </Text>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: palette.elevated }]}>
                      <View
                        style={[
                          styles.barFill,
                          { width: `${pct}%`, backgroundColor: palette.brandPrimary },
                        ]}
                      />
                    </View>
                  </View>
                );
              })
            )}
          </SurfaceCard>
        </>
      ) : null}

      <SurfaceCard>
        <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Quick Actions</Text>
        <PrimaryButton
          label="Manage Hostels, Rooms & Allocations"
          variant="secondary"
          onPress={() => router.push('/(admin)/infrastructure')}
          testID="admin-quick-infra"
        />
        <PrimaryButton
          label="Provision Users & Warden Assignments"
          variant="secondary"
          onPress={() => router.push('/(admin)/users')}
          testID="admin-quick-users"
        />
        <PrimaryButton
          label="Edit Rules & Inspect Audit Logs"
          variant="secondary"
          onPress={() => router.push('/(admin)/rules')}
          testID="admin-quick-rules"
        />
      </SurfaceCard>
    </ScreenScrollContainer>
  );
}

const styles = StyleSheet.create({
  eyebrow: { fontSize: 12, fontWeight: '800', letterSpacing: 0.7 },
  title: { fontSize: 22, fontWeight: '800' },
  subtitle: { fontSize: 13 },
  gridRow: { flexDirection: 'row', gap: SPACING.md },
  gridCol: { gap: SPACING.md },
  metricLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  metricNum: { fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  barItem: { gap: 4, marginTop: 4 },
  barHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: SPACING.sm },
  barLabel: { fontSize: 13, fontWeight: '600', flex: 1 },
  barValue: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  barTrack: { height: 10, borderRadius: 5, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 5 },
});
