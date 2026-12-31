import { formatIstDateTime, PASS_STATUSES, type GatePassDto, type PassStatus } from '@chgps/shared';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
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

export default function WardenHistoryScreen() {
  const { palette } = useChgpsTheme();
  const { realtimeTick } = useRealtime();

  const [statusFilter, setStatusFilter] = useState<PassStatus | 'ALL'>('ALL');
  const [items, setItems] = useState<GatePassDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await gatePassApi.wardenHistory({
          page: 1,
          limit: 50,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
        });
        setItems(res.data.gatePasses);
        setTotal(res.meta.total ?? res.data.gatePasses.length);
      } catch (err: unknown) {
        setError(
          err instanceof ApiClientError ? err.message : 'Unable to load hostel pass history',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [statusFilter],
  );

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, realtimeTick]);

  return (
    <ScreenScrollContainer
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void loadHistory(true)} />
      }
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        <ChipButton
          label="ALL"
          selected={statusFilter === 'ALL'}
          onPress={() => setStatusFilter('ALL')}
        />
        {PASS_STATUSES.map((status) => (
          <ChipButton
            key={status}
            label={status}
            selected={statusFilter === status}
            onPress={() => setStatusFilter(status)}
          />
        ))}
      </ScrollView>

      <Text style={[styles.count, { color: palette.textSecondary }]}>
        {items.length} of {total} scoped pass records
      </Text>

      {error ? (
        <StateBanner
          tone="error"
          message={error}
          actionLabel="Retry"
          onAction={() => void loadHistory()}
        />
      ) : null}

      {loading ? (
        <LoadingState message="Loading hostel pass history..." />
      ) : items.length === 0 ? (
        <EmptyState
          icon="document-text-outline"
          title="No Historical Records"
          description="No passes found for this filter inside your assigned hostels."
        />
      ) : (
        items.map((pass) => (
          <SurfaceCard key={pass.id} testID={`warden-history-card-${pass.passCode}`}>
            <View style={styles.rowBetween}>
              <Text style={[styles.passCode, { color: palette.textPrimary }]}>{pass.passCode}</Text>
              <PassStatusBadge
                status={pass.status}
                passType={pass.passType}
                isLateReturn={pass.isLateReturn}
                lateByMinutes={pass.lateByMinutes}
              />
            </View>
            <Text style={[styles.studentLine, { color: palette.textPrimary }]}>
              {pass.studentName} ({pass.studentRollNumber}) • {pass.hostelCode} Room{' '}
              {pass.roomNumber}
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              Destination: {pass.destination}
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              Planned: {formatIstDateTime(pass.plannedOutAt)} →{' '}
              {formatIstDateTime(pass.plannedReturnAt)}
            </Text>
            {pass.actualOutAt ? (
              <Text style={[styles.meta, { color: palette.statusOut }]}>
                Exit ({pass.exitGate ?? 'Gate'}): {formatIstDateTime(pass.actualOutAt)}
              </Text>
            ) : null}
            {pass.actualInAt ? (
              <Text style={[styles.meta, { color: palette.statusApproved }]}>
                Return ({pass.entryGate ?? 'Gate'}): {formatIstDateTime(pass.actualInAt)}
              </Text>
            ) : null}
          </SurfaceCard>
        ))
      )}
    </ScreenScrollContainer>
  );
}

const styles = StyleSheet.create({
  chips: { gap: SPACING.sm, paddingVertical: 4 },
  count: { fontSize: 12, fontWeight: '600' },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  passCode: { fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  studentLine: { fontSize: 14, fontWeight: '700' },
  meta: { fontSize: 12, lineHeight: 18 },
});
