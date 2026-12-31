import { formatIstDateTime, PASS_TYPES, type GatePassDto, type PassType } from '@chgps/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ApiClientError, gatePassApi } from '../../src/api/client';
import { useAuth } from '../../src/auth/AuthContext';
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

export default function WardenQueueScreen() {
  const { user } = useAuth();
  const { palette } = useChgpsTheme();
  const { realtimeTick } = useRealtime();

  const [selectedHostelId, setSelectedHostelId] = useState<string | undefined>(undefined);
  const [passTypeFilter, setPassTypeFilter] = useState<PassType | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [items, setItems] = useState<GatePassDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [modalAction, setModalAction] = useState<{
    mode: 'APPROVE' | 'REJECT';
    pass: GatePassDto;
  } | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);

  const loadQueue = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await gatePassApi.wardenQueue({
          page: 1,
          limit: 50,
          hostelId: selectedHostelId,
          passType: passTypeFilter === 'ALL' ? undefined : passTypeFilter,
        });
        setItems(res.data.gatePasses);
        setTotal(res.meta.total ?? res.data.gatePasses.length);
      } catch (err: unknown) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load approval queue');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedHostelId, passTypeFilter],
  );

  useEffect(() => {
    void loadQueue();
  }, [loadQueue, realtimeTick]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (p) =>
        p.studentName.toLowerCase().includes(q) ||
        p.studentRollNumber.toLowerCase().includes(q) ||
        p.passCode.toLowerCase().includes(q) ||
        p.destination.toLowerCase().includes(q),
    );
  }, [items, searchQuery]);

  const handleConfirmDecision = async () => {
    if (!modalAction) return;
    setActionError(null);

    if (modalAction.mode === 'REJECT' && actionNote.trim().length < 5) {
      setActionError('Rejection reason must be at least 5 characters.');
      return;
    }

    setSubmittingAction(true);
    try {
      if (modalAction.mode === 'APPROVE') {
        const res = await gatePassApi.approvePass(modalAction.pass.id, {
          reviewNote: actionNote.trim() || undefined,
        });
        setNotice(`Approved ${res.gatePass.passCode}. Signed exit QR issued.`);
      } else {
        const res = await gatePassApi.rejectPass(modalAction.pass.id, actionNote.trim());
        setNotice(`Declined ${res.gatePass.passCode}.`);
      }
      setModalAction(null);
      setActionNote('');
      await loadQueue(true);
    } catch (err: unknown) {
      if (err instanceof ApiClientError && err.status === 409) {
        setModalAction(null);
        setNotice('Pass status changed concurrently; queue refreshed.');
        await loadQueue(true);
      } else {
        setActionError(err instanceof ApiClientError ? err.message : 'Unable to process decision');
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const assigned = user?.assignedHostels ?? [];

  return (
    <ScreenScrollContainer
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void loadQueue(true)} />
      }
    >
      <SurfaceCard testID="warden-overview-card">
        <Text style={[styles.eyebrow, { color: palette.statusApproved }]}>WARDEN QUEUE</Text>
        <Text testID="user-fullname" style={[styles.title, { color: palette.textPrimary }]}>
          {user?.fullName}
        </Text>
        <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
          {assigned.length > 0
            ? `Assigned: ${assigned.map((h) => h.hostelCode).join(', ')} • ${total} pending`
            : 'No assigned hostels'}
        </Text>
        <FormField
          label="Search Queue"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search roll no, student name, pass code..."
          testID="warden-queue-search"
        />
        {assigned.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            <ChipButton
              label="All Hostels"
              selected={!selectedHostelId}
              onPress={() => setSelectedHostelId(undefined)}
            />
            {assigned.map((h) => (
              <ChipButton
                key={h.hostelId}
                label={h.hostelCode}
                selected={selectedHostelId === h.hostelId}
                onPress={() => setSelectedHostelId(h.hostelId)}
              />
            ))}
          </ScrollView>
        ) : null}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          <ChipButton
            label="ALL"
            selected={passTypeFilter === 'ALL'}
            onPress={() => setPassTypeFilter('ALL')}
          />
          {PASS_TYPES.map((t) => (
            <ChipButton
              key={t}
              label={t}
              selected={passTypeFilter === t}
              tone={t === 'EMERGENCY' ? 'danger' : 'brand'}
              onPress={() => setPassTypeFilter(t)}
            />
          ))}
        </ScrollView>
      </SurfaceCard>

      {notice ? <StateBanner tone="success" message={notice} testID="warden-queue-notice" /> : null}
      {error ? (
        <StateBanner
          tone="error"
          message={error}
          actionLabel="Retry"
          onAction={() => void loadQueue()}
        />
      ) : null}

      {loading ? (
        <LoadingState message="Loading pending pass requests..." />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon="checkmark-circle-outline"
          title="Approval Queue Clear"
          description="No pending pass requests match the current filter in your assigned hostels."
        />
      ) : (
        filteredItems.map((pass) => (
          <SurfaceCard key={pass.id} testID={`warden-queue-card-${pass.passCode}`}>
            <View style={styles.rowBetween}>
              <Text style={[styles.passCode, { color: palette.textPrimary }]}>{pass.passCode}</Text>
              <PassStatusBadge status={pass.status} passType={pass.passType} />
            </View>
            <Text style={[styles.studentLine, { color: palette.textPrimary }]}>
              {pass.studentName} ({pass.studentRollNumber})
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              {pass.hostelCode} • Block {pass.blockCode}, Room {pass.roomNumber}
            </Text>
            <Text style={[styles.detailText, { color: palette.textPrimary }]}>
              Destination: {pass.destination}
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              Reason: {pass.reason}
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              Window: {formatIstDateTime(pass.plannedOutAt)} →{' '}
              {formatIstDateTime(pass.plannedReturnAt)}
            </Text>
            <View style={styles.actionsRow}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Reject"
                  variant="danger"
                  onPress={() => {
                    setActionError(null);
                    setActionNote('');
                    setModalAction({ mode: 'REJECT', pass });
                  }}
                  testID={`warden-reject-${pass.passCode}`}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Approve"
                  variant="approved"
                  onPress={() => {
                    setActionError(null);
                    setActionNote('');
                    setModalAction({ mode: 'APPROVE', pass });
                  }}
                  testID={`warden-approve-${pass.passCode}`}
                />
              </View>
            </View>
          </SurfaceCard>
        ))
      )}

      <Modal
        visible={Boolean(modalAction)}
        transparent
        animationType="fade"
        onRequestClose={() => setModalAction(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalBox,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: palette.textPrimary }]}>
              {modalAction?.mode === 'APPROVE'
                ? `Approve ${modalAction.pass.passCode}?`
                : `Reject ${modalAction?.pass.passCode}?`}
            </Text>
            <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
              {modalAction?.pass.studentName} ({modalAction?.pass.studentRollNumber})
            </Text>
            {actionError ? <StateBanner tone="error" message={actionError} /> : null}
            <FormField
              label={
                modalAction?.mode === 'REJECT'
                  ? 'Mandatory Rejection Reason'
                  : 'Approval Note (Optional)'
              }
              value={actionNote}
              onChangeText={setActionNote}
              multiline
              placeholder={
                modalAction?.mode === 'REJECT'
                  ? 'Minimum 5 characters explaining decision'
                  : 'Optional note for student'
              }
              testID="warden-decision-note-input"
            />
            <View style={styles.actionsRow}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Cancel"
                  variant="secondary"
                  disabled={submittingAction}
                  onPress={() => setModalAction(null)}
                  testID="warden-decision-cancel-btn"
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label={modalAction?.mode === 'APPROVE' ? 'Confirm Approve' : 'Confirm Reject'}
                  variant={modalAction?.mode === 'APPROVE' ? 'approved' : 'danger'}
                  loading={submittingAction}
                  onPress={() => void handleConfirmDecision()}
                  testID="warden-decision-confirm-btn"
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
  eyebrow: { fontSize: 12, fontWeight: '800', letterSpacing: 0.7 },
  title: { fontSize: 22, fontWeight: '800' },
  subtitle: { fontSize: 13 },
  chips: { gap: SPACING.sm, paddingVertical: 4 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  passCode: { fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  studentLine: { fontSize: 15, fontWeight: '700' },
  detailText: { fontSize: 14, fontWeight: '600' },
  meta: { fontSize: 12, lineHeight: 18 },
  actionsRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.xs },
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
