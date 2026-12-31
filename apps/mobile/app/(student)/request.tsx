import { formatIstDateTime, PASS_TYPES, type PassType } from '@chgps/shared';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ApiClientError, gatePassApi, type GatePassRuleDto } from '../../src/api/client';
import { useAuth } from '../../src/auth/AuthContext';
import {
  ChipButton,
  FormField,
  PrimaryButton,
  ScreenScrollContainer,
  StateBanner,
  SurfaceCard,
} from '../../src/components/ui/Primitives';
import { useChgpsTheme } from '../../src/theme/ThemeContext';
import { SPACING } from '../../src/theme/tokens';
import {
  formatDurationCompact,
  formatIstInputParts,
  parseIstDateTimeToUtcIso,
} from '../../src/utils/istForm';

export default function StudentRequestPassScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { palette } = useChgpsTheme();

  const initialOut = useMemo(() => formatIstInputParts(new Date(Date.now() + 15 * 60_000)), []);
  const initialRet = useMemo(() => formatIstInputParts(new Date(Date.now() + 4 * 3600_000)), []);

  const [passType, setPassType] = useState<PassType>('OUTING');
  const [destination, setDestination] = useState('');
  const [reason, setReason] = useState('');
  const [outDate, setOutDate] = useState(initialOut.dateStr);
  const [outTime, setOutTime] = useState(initialOut.timeStr);
  const [retDate, setRetDate] = useState(initialRet.dateStr);
  const [retTime, setRetTime] = useState(initialRet.timeStr);
  const [rule, setRule] = useState<GatePassRuleDto | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    void gatePassApi
      .getApplicableRule()
      .then((res) => setRule(res.rule))
      .catch(() => undefined);
  }, []);

  const applyPreset = (outOffsetMins: number, durationMins: number) => {
    const start = new Date(Date.now() + outOffsetMins * 60_000);
    const end = new Date(start.getTime() + durationMins * 60_000);
    const sParts = formatIstInputParts(start);
    const eParts = formatIstInputParts(end);
    setOutDate(sParts.dateStr);
    setOutTime(sParts.timeStr);
    setRetDate(eParts.dateStr);
    setRetTime(eParts.timeStr);
    setErrorMessage(null);
  };

  const parsedOut = useMemo(() => parseIstDateTimeToUtcIso(outDate, outTime), [outDate, outTime]);
  const parsedRet = useMemo(() => parseIstDateTimeToUtcIso(retDate, retTime), [retDate, retTime]);

  const durationSummary = useMemo(() => {
    if (!parsedOut.ok || !parsedRet.ok) return 'Invalid IST date/time';
    const diff = parsedRet.date.getTime() - parsedOut.date.getTime();
    if (diff <= 0) return 'Return time must be after planned departure';
    return `${formatDurationCompact(diff)} (${formatIstDateTime(parsedOut.date)} → ${formatIstDateTime(parsedRet.date)})`;
  }, [parsedOut, parsedRet]);

  const handleSubmit = async () => {
    setErrorMessage(null);
    if (destination.trim().length < 3) {
      setErrorMessage('Enter a destination (at least 3 characters).');
      return;
    }
    if (reason.trim().length < 5) {
      setErrorMessage('Enter a valid reason (at least 5 characters).');
      return;
    }
    if (!parsedOut.ok) {
      setErrorMessage(`Planned Exit: ${parsedOut.error}`);
      return;
    }
    if (!parsedRet.ok) {
      setErrorMessage(`Planned Return: ${parsedRet.error}`);
      return;
    }
    if (parsedRet.date <= parsedOut.date) {
      setErrorMessage('Planned return time must be strictly after planned exit time.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await gatePassApi.createPass({
        passType,
        destination: destination.trim(),
        reason: reason.trim(),
        plannedOutAt: parsedOut.iso,
        plannedReturnAt: parsedRet.iso,
      });
      router.replace(`/(student)/passes/${res.gatePass.id}` as never);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to submit gate pass request. Check connection and retry.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScreenScrollContainer>
      {!user?.activeAllocation ? (
        <StateBanner
          tone="error"
          message="You do not have an active hostel room allocation. Ask Hostel Admin to allocate your room before requesting a pass."
        />
      ) : null}

      <SurfaceCard>
        <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Pass Category</Text>
        <View style={styles.chipRow}>
          {PASS_TYPES.map((type) => (
            <ChipButton
              key={type}
              label={type}
              selected={passType === type}
              tone={type === 'EMERGENCY' ? 'danger' : 'brand'}
              onPress={() => setPassType(type)}
              testID={`pass-type-${type}`}
            />
          ))}
        </View>
        {passType === 'EMERGENCY' ? (
          <StateBanner
            tone="warning"
            message="Emergency requests bypass curfew and blackout restrictions and are pinned as URGENT, but still require Warden approval before gate exit."
          />
        ) : null}
        {rule ? (
          <Text style={[styles.helper, { color: palette.textSecondary }]}>
            Curfew: {rule.curfewStartTime}–{rule.curfewEndTime} IST • Max Outing{' '}
            {rule.maxOutingHours}h • Max Leave {rule.maxLeaveDays}d
          </Text>
        ) : null}
      </SurfaceCard>

      {errorMessage ? (
        <StateBanner tone="error" message={errorMessage} testID="request-pass-error" />
      ) : null}

      <SurfaceCard>
        <FormField
          label="Destination"
          value={destination}
          onChangeText={setDestination}
          placeholder="e.g. City Central Library or Home"
          testID="request-destination-input"
        />
        <FormField
          label="Reason"
          value={reason}
          onChangeText={setReason}
          multiline
          placeholder="Brief academic, medical, or family reason"
          testID="request-reason-input"
        />

        <Text style={[styles.label, { color: palette.textSecondary }]}>QUICK IST PRESETS</Text>
        <View style={styles.chipRow}>
          <ChipButton
            label="Now + 3h Outing"
            selected={false}
            onPress={() => applyPreset(5, 180)}
            testID="preset-outing-3h"
          />
          <ChipButton
            label="Now + 24h Leave"
            selected={false}
            onPress={() => applyPreset(15, 1440)}
            testID="preset-leave-24h"
          />
        </View>

        <View style={styles.timeRow}>
          <View style={{ flex: 1 }}>
            <FormField
              label="Exit Date (IST)"
              value={outDate}
              onChangeText={setOutDate}
              placeholder="YYYY-MM-DD"
              testID="request-out-date-input"
            />
          </View>
          <View style={{ flex: 1 }}>
            <FormField
              label="Exit Time (IST)"
              value={outTime}
              onChangeText={setOutTime}
              placeholder="HH:mm"
              testID="request-out-time-input"
            />
          </View>
        </View>

        <View style={styles.timeRow}>
          <View style={{ flex: 1 }}>
            <FormField
              label="Return Date (IST)"
              value={retDate}
              onChangeText={setRetDate}
              placeholder="YYYY-MM-DD"
              testID="request-ret-date-input"
            />
          </View>
          <View style={{ flex: 1 }}>
            <FormField
              label="Return Time (IST)"
              value={retTime}
              onChangeText={setRetTime}
              placeholder="HH:mm"
              testID="request-ret-time-input"
            />
          </View>
        </View>

        <Text style={[styles.durationText, { color: palette.brandPrimary }]}>
          {durationSummary}
        </Text>

        <PrimaryButton
          label="Submit Gate Pass Request"
          icon="send"
          loading={submitting}
          disabled={!user?.activeAllocation}
          onPress={() => void handleSubmit()}
          testID="request-submit-btn"
        />
      </SurfaceCard>
    </ScreenScrollContainer>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  helper: { fontSize: 12, lineHeight: 18 },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5, marginTop: SPACING.xs },
  timeRow: { flexDirection: 'row', gap: SPACING.sm },
  durationText: { fontSize: 13, fontWeight: '700' },
});
