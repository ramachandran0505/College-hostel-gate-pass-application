import { formatIstDateTime, type GatePassDto } from '@chgps/shared';
import { useCallback, useEffect, useState } from 'react';
import { Modal, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { ApiClientError, gatePassApi } from '../../src/api/client';
import {
  ChipButton,
  EmptyState,
  FormField,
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
import { formatIstInputParts, parseIstDateTimeToUtcIso } from '../../src/utils/istForm';

export default function WardenOutsideScreen() {
  const { palette } = useChgpsTheme();
  const { realtimeTick } = useRealtime();

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'CHECKED_OUT' | 'OVERDUE'>('ALL');
  const [items, setItems] = useState<GatePassDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [extendTarget, setExtendTarget] = useState<GatePassDto | null>(null);
  const [extDate, setExtDate] = useState('');
  const [extTime, setExtTime] = useState('');
  const [extReason, setExtReason] = useState('');
  const [extError, setExtError] = useState<string | null>(null);
  const [extending, setExtending] = useState(false);

  const loadOutside = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await gatePassApi.wardenOutside({
          page: 1,
          limit: 50,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
        });
        setItems(res.data.gatePasses);
      } catch (err: unknown) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load outside tracker');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [statusFilter],
  );

  useEffect(() => {
    void loadOutside();
  }, [loadOutside, realtimeTick]);

  const openExtendModal = (pass: GatePassDto) => {
    const baseMs = Math.max(Date.now(), new Date(pass.plannedReturnAt).getTime()) + 2 * 3600_000;
    const parts = formatIstInputParts(new Date(baseMs));
    setExtDate(parts.dateStr);
    setExtTime(parts.timeStr);
    setExtReason('');
    setExtError(null);
    setExtendTarget(pass);
  };

  const handleConfirmExtend = async () => {
    if (!extendTarget) return;
    setExtError(null);
    if (extReason.trim().length < 5) {
      setExtError('Extension reason must be at least 5 characters.');
      return;
    }
    const parsed = parseIstDateTimeToUtcIso(extDate, extTime);
    if (!parsed.ok) {
      setExtError(parsed.error);
      return;
    }

    setExtending(true);
    try {
      const res = await gatePassApi.extendPass(extendTarget.id, {
        plannedReturnAt: parsed.iso,
        reason: extReason.trim(),
      });
      setNotice(
        `Extended return for ${res.gatePass.passCode} to ${formatIstDateTime(res.gatePass.plannedReturnAt)}.`,
      );
      setExtendTarget(null);
      await loadOutside(true);
    } catch (err: unknown) {
      setExtError(err instanceof ApiClientError ? err.message : 'Unable to extend return time');
    } finally {
      setExtending(false);
    }
  };

  return (
    <ScreenScrollContainer
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void loadOutside(true)} />
      }
    >
      <View style={styles.chips}>
        {(['ALL', 'CHECKED_OUT', 'OVERDUE'] as const).map((st) => (
          <ChipButton
            key={st}
            label={st === 'ALL' ? 'ALL OUTSIDE' : st}
            selected={statusFilter === st}
            tone={st === 'OVERDUE' ? 'danger' : 'brand'}
            onPress={() => setStatusFilter(st)}
            testID={`warden-outside-filter-${st}`}
          />
        ))}
      </View>

      {notice ? <StateBanner tone="success" message={notice} /> : null}
      {error ? (
        <StateBanner
          tone="error"
          message={error}
          actionLabel="Retry"
          onAction={() => void loadOutside()}
        />
      ) : null}

      {loading ? (
        <LoadingState message="Loading students currently outside campus..." />
      ) : items.length === 0 ? (
        <EmptyState
          icon="home-outline"
          title="No Students Outside"
          description="No students in your assigned hostels are currently checked out or overdue."
        />
      ) : (
        items.map((pass) => (
          <SurfaceCard key={pass.id} testID={`warden-outside-card-${pass.passCode}`}>
            <View style={styles.rowBetween}>
              <Text style={[styles.passCode, { color: palette.textPrimary }]}>{pass.passCode}</Text>
              <PassStatusBadge status={pass.status} passType={pass.passType} />
            </View>
            <Text style={[styles.studentLine, { color: palette.textPrimary }]}>
              {pass.studentName} ({pass.studentRollNumber}) • {pass.hostelCode} {pass.roomNumber}
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              Exited: {pass.actualOutAt ? formatIstDateTime(pass.actualOutAt) : 'Recorded'} via{' '}
              {pass.exitGate ?? 'Gate'}
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              Planned Return: {formatIstDateTime(pass.plannedReturnAt)}
            </Text>
            <PrimaryButton
              label="Extend Return Time"
              variant="secondary"
              icon="time-outline"
              onPress={() => openExtendModal(pass)}
              testID={`warden-extend-${pass.passCode}`}
            />
          </SurfaceCard>
        ))
      )}

      <Modal
        visible={Boolean(extendTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setExtendTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalBox,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: palette.textPrimary }]}>
              Extend Return: {extendTarget?.passCode}
            </Text>
            {extError ? <StateBanner tone="error" message={extError} /> : null}
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <FormField
                  label="New Date (IST)"
                  value={extDate}
                  onChangeText={setExtDate}
                  placeholder="YYYY-MM-DD"
                  testID="warden-extend-date"
                />
              </View>
              <View style={{ flex: 1 }}>
                <FormField
                  label="New Time (IST)"
                  value={extTime}
                  onChangeText={setExtTime}
                  placeholder="HH:mm"
                  testID="warden-extend-time"
                />
              </View>
            </View>
            <FormField
              label="Mandatory Audit Reason"
              value={extReason}
              onChangeText={setExtReason}
              multiline
              placeholder="Explain approved extension (min 5 chars)"
              testID="warden-extend-reason"
            />
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Cancel"
                  variant="secondary"
                  disabled={extending}
                  onPress={() => setExtendTarget(null)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Confirm Extend"
                  variant="primary"
                  loading={extending}
                  onPress={() => void handleConfirmExtend()}
                  testID="warden-extend-confirm-btn"
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </ScreenScrollContainer>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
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
  row: { flexDirection: 'row', gap: SPACING.sm },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  modalBox: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 16,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  modalTitle: { fontSize: 18, fontWeight: '800' },
});
