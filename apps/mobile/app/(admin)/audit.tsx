import { formatIstDateTime, type AuditAction } from '@chgps/shared';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { adminApi, ApiClientError, type AuditLogDto } from '../../src/api/client';
import {
  ChipButton,
  EmptyState,
  LoadingState,
  ScreenScrollContainer,
  StateBanner,
  SurfaceCard,
} from '../../src/components/ui/Primitives';
import { useChgpsTheme } from '../../src/theme/ThemeContext';
import { SPACING } from '../../src/theme/tokens';

const QUICK_AUDIT_FILTERS: ReadonlyArray<AuditAction | 'ALL'> = [
  'ALL',
  'PASS_CREATED',
  'PASS_APPROVED',
  'QR_EXIT_VERIFIED',
  'QR_ENTRY_VERIFIED',
  'MANUAL_FALLBACK_EXIT',
  'QR_DUPLICATE_ATTEMPT',
  'UNAUTHORIZED_SCOPE_ATTEMPT',
  'USER_STATUS_CHANGED',
  'ALLOCATION_CHANGED',
  'RULE_UPDATED',
];

export default function AdminAuditLogsScreen() {
  const { palette } = useChgpsTheme();

  const [actionFilter, setActionFilter] = useState<AuditAction | 'ALL'>('ALL');
  const [logs, setLogs] = useState<AuditLogDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await adminApi.listAuditLogs({
          page: 1,
          limit: 50,
          action: actionFilter === 'ALL' ? undefined : actionFilter,
        });
        setLogs(res.data.auditLogs);
        setTotal(res.meta.total ?? res.data.auditLogs.length);
      } catch (err: unknown) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to fetch audit logs');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [actionFilter],
  );

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <ScreenScrollContainer
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void loadLogs(true)} />
      }
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        {QUICK_AUDIT_FILTERS.map((act) => (
          <ChipButton
            key={act}
            label={act}
            selected={actionFilter === act}
            tone={
              act === 'UNAUTHORIZED_SCOPE_ATTEMPT' || act === 'QR_DUPLICATE_ATTEMPT'
                ? 'danger'
                : 'brand'
            }
            onPress={() => setActionFilter(act)}
            testID={`admin-audit-filter-${act}`}
          />
        ))}
      </ScrollView>

      <Text style={[styles.count, { color: palette.textSecondary }]}>
        Showing {logs.length} of {total} redacted audit entries
      </Text>

      {error ? (
        <StateBanner
          tone="error"
          message={error}
          actionLabel="Retry"
          onAction={() => void loadLogs()}
        />
      ) : null}

      {loading ? (
        <LoadingState message="Loading immutable audit logs..." />
      ) : logs.length === 0 ? (
        <EmptyState
          icon="document-lock-outline"
          title="No Audit Records"
          description="No audit entries match the selected action filter."
        />
      ) : (
        logs.map((entry) => (
          <SurfaceCard key={entry.id} testID={`admin-audit-${entry.action}`}>
            <View style={styles.rowBetween}>
              <Text style={[styles.actionTitle, { color: palette.brandPrimary }]}>
                {entry.action}
              </Text>
              <Text style={[styles.meta, { color: palette.textSecondary }]}>
                {entry.actorRole ?? 'SYSTEM'}
              </Text>
            </View>
            <Text style={[styles.meta, { color: palette.textPrimary }]}>
              {entry.entityType}: {entry.entityId}
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              {formatIstDateTime(entry.createdAt)}
            </Text>
            {Object.keys(entry.metadata).length > 0 ? (
              <Text style={[styles.metaCode, { color: palette.textSecondary }]}>
                {JSON.stringify(entry.metadata)}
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
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  actionTitle: { fontSize: 14, fontWeight: '800' },
  meta: { fontSize: 12, lineHeight: 18 },
  metaCode: { fontSize: 11, fontFamily: 'monospace' },
});
