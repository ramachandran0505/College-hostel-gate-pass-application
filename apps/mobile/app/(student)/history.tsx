import { formatIstDateTime, PASS_STATUSES, type GatePassDto, type PassStatus } from '@chgps/shared';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ApiClientError, gatePassApi } from '../../src/api/client';
import {
  ChipButton,
  EmptyState,
  LoadingState,
  PassStatusBadge,
  ScreenScrollContainer,
  StateBanner,
} from '../../src/components/ui/Primitives';
import { useRealtime } from '../../src/realtime/RealtimeContext';
import { useChgpsTheme } from '../../src/theme/ThemeContext';
import { RADII, SPACING } from '../../src/theme/tokens';

export default function StudentHistoryScreen() {
  const router = useRouter();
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
        const res = await gatePassApi.listMyPasses({
          page: 1,
          limit: 50,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
        });
        setItems(res.data.gatePasses);
        setTotal(res.meta.total ?? res.data.gatePasses.length);
      } catch (err: unknown) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to fetch pass history');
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
          testID="student-history-filter-ALL"
        />
        {PASS_STATUSES.map((status) => (
          <ChipButton
            key={status}
            label={status}
            selected={statusFilter === status}
            onPress={() => setStatusFilter(status)}
            testID={`student-history-filter-${status}`}
          />
        ))}
      </ScrollView>

      <Text style={[styles.countText, { color: palette.textSecondary }]}>
        Showing {items.length} of {total} gate passes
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
        <LoadingState message="Loading gate pass history..." />
      ) : items.length === 0 ? (
        <EmptyState
          icon="time-outline"
          title="No Matching Passes"
          description="Try another status filter or create a new gate pass request."
        />
      ) : (
        items.map((pass) => (
          <Pressable
            key={pass.id}
            testID={`student-pass-row-${pass.passCode}`}
            onPress={() => router.push(`/(student)/passes/${pass.id}` as never)}
            style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <View style={styles.headerRow}>
              <Text style={[styles.passCode, { color: palette.textPrimary }]}>{pass.passCode}</Text>
              <PassStatusBadge
                status={pass.status}
                passType={pass.passType}
                isLateReturn={pass.isLateReturn}
                lateByMinutes={pass.lateByMinutes}
              />
            </View>
            <Text style={[styles.dest, { color: palette.textPrimary }]}>{pass.destination}</Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              Out: {formatIstDateTime(pass.plannedOutAt)}
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              Return: {formatIstDateTime(pass.plannedReturnAt)}
            </Text>
          </Pressable>
        ))
      )}
    </ScreenScrollContainer>
  );
}

const styles = StyleSheet.create({
  chips: { gap: SPACING.sm, paddingVertical: 4 },
  countText: { fontSize: 12, fontWeight: '600' },
  card: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING.lg,
    gap: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  passCode: { fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  dest: { fontSize: 15, fontWeight: '700' },
  meta: { fontSize: 12 },
});
