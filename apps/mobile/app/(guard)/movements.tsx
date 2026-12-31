import { formatIstDateTime, type GatePassGuardMaskedDto, type ScanType } from '@chgps/shared';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { ApiClientError, gatePassApi } from '../../src/api/client';
import {
  ChipButton,
  EmptyState,
  LoadingState,
  PassStatusBadge,
  ScreenScrollContainer,
  StateBanner,
  SurfaceCard,
} from '../../src/components/ui/Primitives';
import { useRealtime } from '../../src/realtime/RealtimeContext';
import { useChgpsTheme } from '../../src/theme/ThemeContext';
import { SPACING } from '../../src/theme/tokens';

export default function GuardMovementsScreen() {
  const { palette } = useChgpsTheme();
  const { realtimeTick } = useRealtime();

  const [scanFilter, setScanFilter] = useState<ScanType | 'ALL'>('ALL');
  const [items, setItems] = useState<GatePassGuardMaskedDto[]>([]);
  const [outsideCount, setOutsideCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMovements = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await gatePassApi.guardMovements({
          page: 1,
          limit: 50,
          scanType: scanFilter === 'ALL' ? undefined : scanFilter,
        });
        setItems(res.data.movements);
        setOutsideCount(res.data.outsideCount);
      } catch (err: unknown) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load gate movements');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [scanFilter],
  );

  useEffect(() => {
    void loadMovements();
  }, [loadMovements, realtimeTick]);

  return (
    <ScreenScrollContainer
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void loadMovements(true)} />
      }
    >
      <SurfaceCard testID="guard-outside-summary-card">
        <Text style={[styles.eyebrow, { color: palette.statusOut }]}>LIVE CAMPUS SUMMARY</Text>
        <Text style={[styles.metricValue, { color: palette.textPrimary }]}>
          {outsideCount} Student(s) Currently Outside
        </Text>
        <View style={styles.chips}>
          {(['ALL', 'EXIT', 'ENTRY'] as const).map((type) => (
            <ChipButton
              key={type}
              label={type}
              selected={scanFilter === type}
              onPress={() => setScanFilter(type)}
              testID={`guard-movements-filter-${type}`}
            />
          ))}
        </View>
      </SurfaceCard>

      {error ? (
        <StateBanner
          tone="error"
          message={error}
          actionLabel="Retry"
          onAction={() => void loadMovements()}
        />
      ) : null}

      {loading ? (
        <LoadingState message="Loading redacted gate movement log..." />
      ) : items.length === 0 ? (
        <EmptyState
          icon="swap-vertical-outline"
          title="No Verified Movements"
          description="Exit and return movements verified at campus gates appear here."
        />
      ) : (
        items.map((mov) => (
          <SurfaceCard key={mov.id} testID={`guard-movement-${mov.passCode}`}>
            <View style={styles.rowBetween}>
              <Text style={[styles.passCode, { color: palette.textPrimary }]}>{mov.passCode}</Text>
              <PassStatusBadge
                status={mov.status}
                passType={mov.passType}
                isLateReturn={mov.isLateReturn}
                lateByMinutes={mov.lateByMinutes}
              />
            </View>
            <Text style={[styles.studentLine, { color: palette.textPrimary }]}>
              {mov.student.fullName} ({mov.student.institutionalId})
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              {mov.student.hostelCode} • Block {mov.student.blockCode}, Room{' '}
              {mov.student.roomNumber}
            </Text>
            {mov.actualOutAt ? (
              <Text style={[styles.meta, { color: palette.statusOut }]}>
                Exit ({mov.exitGate ?? 'Gate'}): {formatIstDateTime(mov.actualOutAt)}
              </Text>
            ) : null}
            {mov.actualInAt ? (
              <Text style={[styles.meta, { color: palette.statusApproved }]}>
                Entry ({mov.entryGate ?? 'Gate'}): {formatIstDateTime(mov.actualInAt)}
              </Text>
            ) : null}
            {mov.student.emergencyContactPhone ? (
              <Text style={[styles.meta, { color: palette.statusDanger }]}>
                Emergency Phone: {mov.student.emergencyContactPhone}
              </Text>
            ) : null}
          </SurfaceCard>
        ))
      )}
    </ScreenScrollContainer>
  );
}

const styles = StyleSheet.create({
  eyebrow: { fontSize: 12, fontWeight: '800', letterSpacing: 0.7 },
  metricValue: { fontSize: 20, fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.xs },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  passCode: { fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  studentLine: { fontSize: 15, fontWeight: '700' },
  meta: { fontSize: 12, lineHeight: 18 },
});
