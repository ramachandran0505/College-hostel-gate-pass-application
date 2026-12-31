import { formatIstDateTime, type ScanType, type VerifyScanResponseDto } from '@chgps/shared';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ApiClientError, gatePassApi } from '../../src/api/client';
import { STANDARD_GATE_IDS, useGuardGate } from '../../src/auth/GuardGateContext';
import {
  ChipButton,
  FormField,
  PrimaryButton,
  ScreenScrollContainer,
  StateBanner,
  SurfaceCard,
} from '../../src/components/ui/Primitives';
import { useChgpsTheme } from '../../src/theme/ThemeContext';
import { RADII, SPACING } from '../../src/theme/tokens';
import { generateClientUuidV4, sanitizeGateIdInput } from '../../src/utils/istForm';

interface PendingScanAttempt {
  qrToken: string;
  scanType: ScanType;
  gateId: string;
  idempotencyKey: string;
}

export default function GuardScanScreen() {
  const [isFocused, setIsFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => setIsFocused(false);
    }, []),
  );
  const router = useRouter();
  const { palette } = useChgpsTheme();
  const { gateId, setGateId } = useGuardGate();
  const [permission, requestPermission] = useCameraPermissions();

  const [scanType, setScanType] = useState<ScanType>('EXIT');
  const [customGateInput, setCustomGateInput] = useState(gateId);
  const [torchOn, setTorchOn] = useState(false);
  const [scanLocked, setScanLocked] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verdict, setVerdict] = useState<VerifyScanResponseDto | null>(null);
  const [scanError, setScanError] = useState<{
    message: string;
    retryableNetwork: boolean;
  } | null>(null);

  const pendingAttemptRef = useRef<PendingScanAttempt | null>(null);

  const executeVerification = async (attempt: PendingScanAttempt) => {
    setVerifying(true);
    setScanError(null);
    setVerdict(null);
    try {
      const res = await gatePassApi.verifyScan(attempt);
      setVerdict(res);
      if (res.isLateReturn) {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
          () => undefined,
        );
      } else {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => undefined,
        );
      }
    } catch (err: unknown) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
        () => undefined,
      );
      const isNetwork =
        err instanceof ApiClientError &&
        (err.code === 'NETWORK_ERROR' || err.code === 'TIMEOUT_ERROR');
      setScanError({
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Verification failed. No offline approval granted.',
        retryableNetwork: isNetwork,
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleBarcodeScanned = (result: BarcodeScanningResult) => {
    if (scanLocked || verifying || !result.data) return;
    setScanLocked(true);
    const attempt: PendingScanAttempt = {
      qrToken: result.data.trim(),
      scanType,
      gateId,
      idempotencyKey: generateClientUuidV4(),
    };
    pendingAttemptRef.current = attempt;
    void executeVerification(attempt);
  };

  const handleRetrySameAttempt = () => {
    if (!pendingAttemptRef.current || verifying) return;
    void executeVerification(pendingAttemptRef.current);
  };

  const handleResetScanner = () => {
    pendingAttemptRef.current = null;
    setVerdict(null);
    setScanError(null);
    setScanLocked(false);
  };

  return (
    <ScreenScrollContainer>
      <SurfaceCard testID="guard-controls-card">
        <Text style={[styles.eyebrow, { color: palette.statusApproved }]}>
          GATE VERIFICATION • {gateId}
        </Text>
        <View style={styles.row}>
          {(['EXIT', 'ENTRY'] as const).map((mode) => (
            <ChipButton
              key={mode}
              label={`MODE: ${mode}`}
              selected={scanType === mode}
              tone={mode === 'EXIT' ? 'brand' : 'approved'}
              onPress={() => {
                setScanType(mode);
                handleResetScanner();
              }}
              testID={`guard-mode-${mode}`}
            />
          ))}
        </View>

        <View style={styles.row}>
          {STANDARD_GATE_IDS.map((g) => (
            <ChipButton
              key={g}
              label={g}
              selected={gateId === g}
              onPress={() => {
                setGateId(g);
                setCustomGateInput(g);
              }}
              testID={`guard-gate-${g}`}
            />
          ))}
        </View>

        <View style={styles.gateCustomRow}>
          <View style={{ flex: 1 }}>
            <FormField
              label="Active Gate Identifier"
              value={customGateInput}
              onChangeText={(txt) => setCustomGateInput(sanitizeGateIdInput(txt))}
              placeholder="MAIN_GATE"
              testID="guard-custom-gate-input"
            />
          </View>
          <View style={{ justifyContent: 'flex-end' }}>
            <PrimaryButton
              label="Apply Gate"
              variant="secondary"
              onPress={() => setGateId(customGateInput)}
              testID="guard-apply-gate-btn"
            />
          </View>
        </View>
      </SurfaceCard>

      {!permission ? (
        <StateBanner tone="info" message="Checking camera permission status..." />
      ) : !permission.granted ? (
        <SurfaceCard testID="guard-camera-permission-card">
          <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
            Camera Permission Required for QR Scanning
          </Text>
          <Text style={[styles.meta, { color: palette.textSecondary }]}>
            Allow rear camera access to decode student exit/return QR passes, or use Roll Number
            Manual Lookup if camera hardware is unavailable.
          </Text>
          <PrimaryButton
            label="Grant Camera Permission"
            icon="camera"
            onPress={() => void requestPermission()}
            testID="guard-request-camera-btn"
          />
          <PrimaryButton
            label="Switch to Manual Roll-No Lookup"
            variant="secondary"
            icon="search"
            onPress={() => router.push('/(guard)/lookup')}
            testID="guard-fallback-lookup-nav"
          />
        </SurfaceCard>
      ) : (
        <SurfaceCard testID="guard-camera-card">
          <View style={styles.cameraWrap}>
            {isFocused ? (
              <CameraView
                style={styles.camera}
                facing="back"
                enableTorch={torchOn}
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={scanLocked ? undefined : handleBarcodeScanned}
              />
            ) : (
              <View style={[styles.cameraPaused, { backgroundColor: palette.elevated }]}>
                <Text style={{ color: palette.textSecondary }}>
                  Camera paused when tab inactive
                </Text>
              </View>
            )}
            <View
              pointerEvents="none"
              style={[
                styles.reticle,
                { borderColor: scanLocked ? palette.statusPending : palette.statusApproved },
              ]}
            />
          </View>

          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                label={torchOn ? 'Torch On' : 'Torch Off'}
                variant="secondary"
                icon={torchOn ? 'flashlight' : 'flashlight-outline'}
                onPress={() => setTorchOn((t) => !t)}
                testID="guard-torch-btn"
              />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                label="Manual Lookup"
                variant="secondary"
                icon="search-outline"
                onPress={() => router.push('/(guard)/lookup')}
                testID="guard-open-lookup-btn"
              />
            </View>
          </View>
        </SurfaceCard>
      )}

      {verifying ? (
        <StateBanner
          tone="info"
          message={`Verifying ${scanType} pass with server at ${gateId}...`}
        />
      ) : null}

      {verdict ? (
        <SurfaceCard testID="guard-verdict-card">
          <StateBanner
            tone={verdict.isLateReturn ? 'warning' : 'success'}
            message={
              verdict.idempotentReplay
                ? `Idempotent Retry Confirmed: ${verdict.passCode} already verified for ${verdict.scanType} (${verdict.newStatus}).`
                : verdict.isLateReturn
                  ? `LATE RETURN VERIFIED (+${verdict.lateByMinutes}m): ${verdict.passCode} → ${verdict.newStatus}`
                  : `VALID ${verdict.scanType}: ${verdict.passCode} → ${verdict.newStatus}`
            }
          />
          <Text style={[styles.verdictName, { color: palette.textPrimary }]}>
            {verdict.student.fullName} ({verdict.student.institutionalId})
          </Text>
          <Text style={[styles.meta, { color: palette.textSecondary }]}>
            {verdict.student.hostelCode} • Block {verdict.student.blockCode}, Room{' '}
            {verdict.student.roomNumber} • Gate: {verdict.gateId}
          </Text>
          <Text style={[styles.meta, { color: palette.textSecondary }]}>
            Server Time: {formatIstDateTime(verdict.timestamp)}
          </Text>
          <PrimaryButton
            label="Scan Next Pass"
            variant="primary"
            icon="scan"
            onPress={handleResetScanner}
            testID="guard-scan-next-btn"
          />
        </SurfaceCard>
      ) : null}

      {scanError ? (
        <SurfaceCard testID="guard-error-card">
          <StateBanner
            tone={scanError.retryableNetwork ? 'offline' : 'error'}
            message={scanError.message}
          />
          {scanError.retryableNetwork ? (
            <PrimaryButton
              label="Retry Same Verification (Idempotent)"
              variant="primary"
              icon="refresh"
              onPress={handleRetrySameAttempt}
              loading={verifying}
              testID="guard-retry-same-btn"
            />
          ) : null}
          <PrimaryButton
            label="Clear & Scan Another QR"
            variant="secondary"
            onPress={handleResetScanner}
            testID="guard-clear-error-btn"
          />
        </SurfaceCard>
      ) : null}
    </ScreenScrollContainer>
  );
}

const styles = StyleSheet.create({
  eyebrow: { fontSize: 12, fontWeight: '800', letterSpacing: 0.7 },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  gateCustomRow: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'flex-end' },
  cameraWrap: {
    height: 280,
    borderRadius: RADII.md,
    overflow: 'hidden',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  camera: { width: '100%', height: '100%' },
  cameraPaused: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reticle: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderWidth: 3,
    borderRadius: 16,
  },
  verdictName: { fontSize: 16, fontWeight: '800' },
  meta: { fontSize: 13, lineHeight: 19 },
});
