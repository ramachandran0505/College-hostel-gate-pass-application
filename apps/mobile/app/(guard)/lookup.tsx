import {
  formatIstDateTime,
  type GatePassGuardMaskedDto,
  type ScanType,
  type VerifyScanResponseDto,
} from '@chgps/shared';
import { useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { ApiClientError, gatePassApi } from '../../src/api/client';
import { useGuardGate } from '../../src/auth/GuardGateContext';
import {
  EmptyState,
  FormField,
  LoadingState,
  PassStatusBadge,
  PrimaryButton,
  ScreenScrollContainer,
  StateBanner,
  SurfaceCard,
} from '../../src/components/ui/Primitives';
import { useChgpsTheme } from '../../src/theme/ThemeContext';
import { SPACING } from '../../src/theme/tokens';
import { generateClientUuidV4 } from '../../src/utils/istForm';

interface LookupResult {
  student: {
    id: string;
    fullName: string;
    institutionalId: string;
    status: string;
    hostelCode: string | null;
    hostelName: string | null;
    blockCode: string | null;
    roomNumber: string | null;
  };
  activePasses: GatePassGuardMaskedDto[];
}

export default function GuardLookupScreen() {
  const { palette } = useChgpsTheme();
  const { gateId } = useGuardGate();

  const [rollQuery, setRollQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const [manualModal, setManualModal] = useState<{
    pass: GatePassGuardMaskedDto;
    scanType: ScanType;
    idempotencyKey: string;
  } | null>(null);
  const [manualReason, setManualReason] = useState('');
  const [manualSubmitting, setManualSubmitting] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualVerdict, setManualVerdict] = useState<VerifyScanResponseDto | null>(null);

  const handleLookup = async (preserveVerdict = false) => {
    const trimmed = rollQuery.trim();
    if (trimmed.length < 2) {
      setLookupError('Enter at least 2 characters of student institutional ID.');
      return;
    }
    setSearching(true);
    setLookupError(null);
    if (!preserveVerdict) {
      setManualVerdict(null);
    }
    try {
      const res = await gatePassApi.guardLookup(trimmed);
      setResult(res);
    } catch (err: unknown) {
      setResult(null);
      setLookupError(
        err instanceof ApiClientError ? err.message : 'Unable to reach CHGPS server for lookup',
      );
    } finally {
      setSearching(false);
    }
  };

  const handleConfirmManualVerify = async () => {
    if (!manualModal) return;
    if (manualReason.trim().length < 5) {
      setManualError('Audit reason must be at least 5 characters.');
      return;
    }
    setManualSubmitting(true);
    setManualError(null);
    try {
      const verdict = await gatePassApi.manualVerify(manualModal.pass.id, {
        scanType: manualModal.scanType,
        gateId,
        reason: manualReason.trim(),
        idempotencyKey: manualModal.idempotencyKey,
      });
      setManualVerdict(verdict);
      setManualModal(null);
      setManualReason('');
      await handleLookup(true);
    } catch (err: unknown) {
      setManualError(
        err instanceof ApiClientError
          ? err.message
          : 'Network error during manual verification. Tap Confirm again to retry safely with same idempotency key.',
      );
    } finally {
      setManualSubmitting(false);
    }
  };

  return (
    <ScreenScrollContainer>
      <SurfaceCard testID="guard-lookup-search-card">
        <Text style={[styles.eyebrow, { color: palette.statusApproved }]}>
          MANUAL FALLBACK • GATE {gateId}
        </Text>
        <Text style={[styles.meta, { color: palette.textSecondary }]}>
          Verify identity against approved server passes when a student phone cannot display QR.
          Manual verification enforces identical FSM approval checks; offline physical emergency
          register SOP awaits institutional sign-off.
        </Text>
        <FormField
          label="Student Institutional ID / Roll Number"
          value={rollQuery}
          onChangeText={setRollQuery}
          autoCapitalize="characters"
          placeholder="e.g. SYN_STU_01"
          testID="guard-lookup-input"
        />
        <PrimaryButton
          label="Search Student Passes"
          icon="search"
          loading={searching}
          onPress={() => void handleLookup()}
          testID="guard-lookup-btn"
        />
      </SurfaceCard>

      {lookupError ? (
        <StateBanner tone="error" message={lookupError} testID="guard-lookup-error" />
      ) : null}

      {manualVerdict ? (
        <StateBanner
          tone={manualVerdict.isLateReturn ? 'warning' : 'success'}
          message={`Audited Manual ${manualVerdict.scanType} Recorded: ${manualVerdict.passCode} → ${manualVerdict.newStatus} at ${manualVerdict.gateId}`}
          testID="guard-manual-verdict-banner"
        />
      ) : null}

      {searching ? (
        <LoadingState message="Searching redacted student pass status..." />
      ) : result ? (
        <>
          <SurfaceCard testID="guard-lookup-student-card">
            <Text style={[styles.studentName, { color: palette.textPrimary }]}>
              {result.student.fullName} ({result.student.institutionalId})
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              Account Status: {result.student.status} •{' '}
              {result.student.hostelCode
                ? `${result.student.hostelCode} Block ${result.student.blockCode} Room ${result.student.roomNumber}`
                : 'No active allocation'}
            </Text>
          </SurfaceCard>

          {result.activePasses.length === 0 ? (
            <EmptyState
              icon="shield-outline"
              title="No Approved or Active Passes"
              description="This student has no APPROVED, CHECKED_OUT, or OVERDUE pass eligible for gate exit or return."
            />
          ) : (
            result.activePasses.map((pass) => {
              const targetScan: ScanType = pass.status === 'APPROVED' ? 'EXIT' : 'ENTRY';
              return (
                <SurfaceCard key={pass.id} testID={`guard-lookup-pass-${pass.passCode}`}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.passCode, { color: palette.textPrimary }]}>
                      {pass.passCode}
                    </Text>
                    <PassStatusBadge status={pass.status} passType={pass.passType} />
                  </View>
                  <Text style={[styles.meta, { color: palette.textSecondary }]}>
                    Window: {formatIstDateTime(pass.plannedOutAt)} →{' '}
                    {formatIstDateTime(pass.plannedReturnAt)}
                  </Text>
                  {pass.student.emergencyContactPhone ? (
                    <Text style={[styles.meta, { color: palette.statusDanger }]}>
                      Emergency Contact: {pass.student.emergencyContactPhone}
                    </Text>
                  ) : null}
                  <PrimaryButton
                    label={`Audited Manual ${targetScan} at ${gateId}`}
                    variant={targetScan === 'EXIT' ? 'primary' : 'approved'}
                    icon="shield-checkmark"
                    onPress={() => {
                      setManualReason('');
                      setManualError(null);
                      setManualModal({
                        pass,
                        scanType: targetScan,
                        idempotencyKey: generateClientUuidV4(),
                      });
                    }}
                    testID={`guard-manual-btn-${pass.passCode}`}
                  />
                </SurfaceCard>
              );
            })
          )}
        </>
      ) : null}

      <Modal
        visible={Boolean(manualModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setManualModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalBox,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: palette.textPrimary }]}>
              Confirm Manual {manualModal?.scanType} ({manualModal?.pass.passCode})
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              Student: {manualModal?.pass.student.fullName} (
              {manualModal?.pass.student.institutionalId}) • Gate: {gateId}
            </Text>
            {manualError ? <StateBanner tone="error" message={manualError} /> : null}
            <FormField
              label="Mandatory Verification Reason"
              value={manualReason}
              onChangeText={setManualReason}
              multiline
              placeholder="e.g. Student phone battery dead; college ID card verified"
              testID="guard-manual-reason-input"
            />
            <View style={styles.rowActions}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Cancel"
                  variant="secondary"
                  disabled={manualSubmitting}
                  onPress={() => setManualModal(null)}
                  testID="guard-manual-cancel-btn"
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label={`Confirm ${manualModal?.scanType}`}
                  variant="approved"
                  loading={manualSubmitting}
                  onPress={() => void handleConfirmManualVerify()}
                  testID="guard-manual-confirm-btn"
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
  meta: { fontSize: 13, lineHeight: 19 },
  studentName: { fontSize: 17, fontWeight: '800' },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  passCode: { fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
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
  rowActions: { flexDirection: 'row', gap: SPACING.sm },
});
