import { formatIstDateTime, type GatePassDto } from '@chgps/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { ApiClientError, gatePassApi } from '../../../src/api/client';
import { useAuth } from '../../../src/auth/AuthContext';
import {
  getCachedPassesForUser,
  upsertSingleCachedPassForUser,
  type CachedAuthorizedPass,
} from '../../../src/auth/qrCache';
import { QrCodeMatrix } from '../../../src/components/QrCodeMatrix';
import {
  ConfirmDialog,
  LoadingState,
  PassStatusBadge,
  PrimaryButton,
  ScreenScrollContainer,
  StateBanner,
  SurfaceCard,
} from '../../../src/components/ui/Primitives';
import { useRealtime } from '../../../src/realtime/RealtimeContext';
import { useChgpsTheme } from '../../../src/theme/ThemeContext';
import { SPACING } from '../../../src/theme/tokens';
import { formatDurationCompact } from '../../../src/utils/istForm';

export default function StudentPassDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const { palette } = useChgpsTheme();
  const { realtimeTick } = useRealtime();

  const [pass, setPass] = useState<GatePassDto | null>(null);
  const [cached, setCached] = useState<CachedAuthorizedPass | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const userId = user?.id ?? null;

  const loadPass = useCallback(
    async (isRefresh = false) => {
      if (!userId || !id) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setOfflineNotice(null);
      setError(null);

      try {
        const res = await gatePassApi.getPassById(String(id));
        const fetched = res.gatePass;
        setPass(fetched);
        await upsertSingleCachedPassForUser(userId, fetched);
        const userCache = await getCachedPassesForUser(userId);
        setCached(userCache.find((c) => c.passId === fetched.id) ?? null);
      } catch (err: unknown) {
        const userCache = await getCachedPassesForUser(userId);
        const hit = userCache.find((c) => c.passId === String(id)) ?? null;
        if (hit) {
          setCached(hit);
          setOfflineNotice(
            `Offline mode: showing securely cached pass synced at ${formatIstDateTime(hit.cachedAt)}.`,
          );
        } else {
          setError(err instanceof ApiClientError ? err.message : 'Unable to load gate pass');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [id, userId],
  );

  useEffect(() => {
    void loadPass();
  }, [loadPass, realtimeTick]);

  const handleCancelPass = async () => {
    if (!pass || !user) return;
    setCancelling(true);
    setError(null);
    try {
      const res = await gatePassApi.cancelPass(pass.id, 'Cancelled by student');
      setPass(res.gatePass);
      await upsertSingleCachedPassForUser(user.id, res.gatePass);
      setConfirmCancel(false);
    } catch (err: unknown) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to cancel gate pass');
      setConfirmCancel(false);
    } finally {
      setCancelling(false);
    }
  };

  if (loading && !pass && !cached) {
    return (
      <ScreenScrollContainer>
        <LoadingState message="Loading gate pass details..." />
      </ScreenScrollContainer>
    );
  }

  const activeQrToken = pass?.qrToken ?? cached?.qrToken ?? null;
  const activeStatus = pass?.status ?? cached?.status;
  const isOutsideWithoutReturnQr =
    (activeStatus === 'CHECKED_OUT' || activeStatus === 'OVERDUE') &&
    (!activeQrToken || (cached && !pass && cached.qrPurpose === 'EXIT'));

  const exitDeadlineIso = pass?.exitWindowEnd ?? cached?.exitWindowEnd;
  const remainingExitMs =
    activeStatus === 'APPROVED' && exitDeadlineIso
      ? new Date(exitDeadlineIso).getTime() - Date.now()
      : null;

  return (
    <ScreenScrollContainer
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void loadPass(true)} />
      }
    >
      {offlineNotice ? <StateBanner tone="offline" message={offlineNotice} /> : null}
      {error ? (
        <StateBanner
          tone="error"
          message={error}
          actionLabel="Retry"
          onAction={() => void loadPass(true)}
        />
      ) : null}

      {pass || cached ? (
        <>
          <SurfaceCard testID="student-pass-summary-card">
            <View style={styles.rowBetween}>
              <Text style={[styles.passCode, { color: palette.textPrimary }]}>
                {pass?.passCode ?? cached?.passCode}
              </Text>
              <PassStatusBadge
                status={(pass?.status ?? cached?.status)!}
                passType={pass?.passType ?? cached?.passType}
                isLateReturn={pass?.isLateReturn ?? false}
                lateByMinutes={pass?.lateByMinutes ?? 0}
              />
            </View>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              {pass?.studentName ?? cached?.studentName} (
              {pass?.studentRollNumber ?? cached?.studentRollNumber}) •{' '}
              {pass?.hostelCode ?? cached?.hostelCode} Room {pass?.roomNumber ?? cached?.roomNumber}
            </Text>
            {pass?.destination ? (
              <Text style={[styles.dest, { color: palette.textPrimary }]}>
                Destination: {pass.destination}
              </Text>
            ) : null}
            {pass?.reason ? (
              <Text style={[styles.meta, { color: palette.textSecondary }]}>
                Reason: {pass.reason}
              </Text>
            ) : null}
          </SurfaceCard>

          {activeQrToken && !isOutsideWithoutReturnQr ? (
            <SurfaceCard testID="student-qr-card">
              <Text style={[styles.sectionTitle, { color: palette.statusApproved }]}>
                {activeStatus === 'APPROVED'
                  ? 'AUTHORIZED EXIT QR CREDENTIAL'
                  : 'AUTHORIZED RETURN QR CREDENTIAL'}
              </Text>
              <QrCodeMatrix value={activeQrToken} testID="student-pass-qr-matrix" />
              <Text style={[styles.qrNote, { color: palette.textSecondary }]}>
                {activeStatus === 'APPROVED' && remainingExitMs !== null
                  ? remainingExitMs > 0
                    ? `Exit window valid for ${formatDurationCompact(remainingExitMs)} (until ${formatIstDateTime(exitDeadlineIso!)})`
                    : `Exit window ended at ${formatIstDateTime(exitDeadlineIso!)}`
                  : 'Present this return QR to campus gate security when re-entering campus.'}
              </Text>
            </SurfaceCard>
          ) : isOutsideWithoutReturnQr ? (
            <StateBanner
              tone="warning"
              message="Return QR credential is not cached on this device yet. Reconnect to sync your return QR, or ask the gate Security Guard for audited Roll Number manual check-in."
            />
          ) : null}

          {pass?.status === 'REJECTED' && pass.reviewNote ? (
            <StateBanner
              tone="error"
              message={`Declined by Warden: ${pass.reviewNote}`}
              testID="student-rejection-reason"
            />
          ) : null}

          {pass ? (
            <SurfaceCard testID="student-timeline-card">
              <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
                Pass Lifecycle Timeline (IST)
              </Text>
              <Text style={[styles.meta, { color: palette.textSecondary }]}>
                • Submitted: {formatIstDateTime(pass.createdAt)}
              </Text>
              <Text style={[styles.meta, { color: palette.textSecondary }]}>
                • Planned Window: {formatIstDateTime(pass.plannedOutAt)} →{' '}
                {formatIstDateTime(pass.plannedReturnAt)}
              </Text>
              {pass.reviewedAt ? (
                <Text style={[styles.meta, { color: palette.textSecondary }]}>
                  • Reviewed: {formatIstDateTime(pass.reviewedAt)}
                  {pass.reviewNote ? ` (${pass.reviewNote})` : ''}
                </Text>
              ) : null}
              {pass.actualOutAt ? (
                <Text style={[styles.meta, { color: palette.statusOut }]}>
                  • Gate Exit ({pass.exitGate ?? 'Gate'}): {formatIstDateTime(pass.actualOutAt)}
                </Text>
              ) : null}
              {pass.markedOverdueAt ? (
                <Text style={[styles.meta, { color: palette.statusPending }]}>
                  • Marked Overdue: {formatIstDateTime(pass.markedOverdueAt)}
                </Text>
              ) : null}
              {pass.actualInAt ? (
                <Text style={[styles.meta, { color: palette.statusApproved }]}>
                  • Gate Return ({pass.entryGate ?? 'Gate'}): {formatIstDateTime(pass.actualInAt)}
                  {pass.isLateReturn ? ` (+${pass.lateByMinutes}m late)` : ' (On time)'}
                </Text>
              ) : null}
              {pass.cancelledAt ? (
                <Text style={[styles.meta, { color: palette.textSecondary }]}>
                  • Cancelled: {formatIstDateTime(pass.cancelledAt)}
                </Text>
              ) : null}
            </SurfaceCard>
          ) : null}

          {pass && (pass.status === 'PENDING' || pass.status === 'APPROVED') ? (
            <PrimaryButton
              label="Cancel Gate Pass"
              variant="danger"
              icon="close-circle"
              onPress={() => setConfirmCancel(true)}
              loading={cancelling}
              testID="student-cancel-pass-btn"
            />
          ) : null}
        </>
      ) : (
        <PrimaryButton
          label="Back to Student Home"
          variant="secondary"
          onPress={() => router.replace('/(student)')}
        />
      )}

      <ConfirmDialog
        visible={confirmCancel}
        title="Cancel Gate Pass?"
        message="Cancelling revokes the gate pass and its QR code immediately. You will need a new request and approval to exit campus."
        confirmLabel="Yes, Cancel Pass"
        busy={cancelling}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => void handleCancelPass()}
      />
    </ScreenScrollContainer>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  passCode: { fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  dest: { fontSize: 15, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 19 },
  sectionTitle: { fontSize: 14, fontWeight: '800', letterSpacing: 0.4 },
  qrNote: { fontSize: 12, textAlign: 'center', lineHeight: 18 },
});
