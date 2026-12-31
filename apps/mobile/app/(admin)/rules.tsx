import { formatIstDateTime } from '@chgps/shared';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  adminApi,
  ApiClientError,
  type AdminHostelDto,
  type GatePassRuleDto,
} from '../../src/api/client';
import {
  ChipButton,
  FormField,
  LoadingState,
  PrimaryButton,
  ScreenScrollContainer,
  StateBanner,
  SurfaceCard,
} from '../../src/components/ui/Primitives';
import { useChgpsTheme } from '../../src/theme/ThemeContext';
import { SPACING } from '../../src/theme/tokens';
import { formatIstInputParts, parseIstDateTimeToUtcIso } from '../../src/utils/istForm';

export default function AdminRulesScreen() {
  const { palette } = useChgpsTheme();

  const [hostels, setHostels] = useState<AdminHostelDto[]>([]);
  const [targetHostelId, setTargetHostelId] = useState<string | null>(null);
  const [rule, setRule] = useState<GatePassRuleDto | null>(null);

  const [curfewStart, setCurfewStart] = useState('21:30');
  const [curfewEnd, setCurfewEnd] = useState('05:30');
  const [maxOutingHours, setMaxOutingHours] = useState('12');
  const [maxLeaveDays, setMaxLeaveDays] = useState('15');
  const [maxActivePasses, setMaxActivePasses] = useState('1');
  const [exitGrace, setExitGrace] = useState('120');
  const [returnGrace, setReturnGrace] = useState('15');
  const [bypassCurfew, setBypassCurfew] = useState(true);
  const [blackouts, setBlackouts] = useState<
    Array<{ startDate: string; endDate: string; reason: string }>
  >([]);

  // New Blackout input (IST date + reason)
  const [bDate, setBDate] = useState(
    () => formatIstInputParts(new Date(Date.now() + 86400_000)).dateStr,
  );
  const [bReason, setBReason] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadRules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [hRes, rRes] = await Promise.all([
        adminApi.listHostels(),
        adminApi.getRule(targetHostelId ?? undefined),
      ]);
      setHostels(hRes.hostels);
      const r = rRes.rule;
      setRule(r);
      setCurfewStart(r.curfewStartTime);
      setCurfewEnd(r.curfewEndTime);
      setMaxOutingHours(String(r.maxOutingHours));
      setMaxLeaveDays(String(r.maxLeaveDays));
      setMaxActivePasses(String(r.maxActivePassesPerStudent));
      setExitGrace(String(r.exitGraceMinutes));
      setReturnGrace(String(r.returnGraceMinutes));
      setBypassCurfew(r.allowStudentEmergencyBypassCurfew);
      setBlackouts(r.blackoutDates ?? []);
    } catch (err: unknown) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to fetch gate pass rules');
    } finally {
      setLoading(false);
    }
  }, [targetHostelId]);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const handleAddBlackout = () => {
    if (bReason.trim().length < 3) {
      setError('Enter a blackout reason (min 3 characters).');
      return;
    }
    const start = parseIstDateTimeToUtcIso(bDate, '00:00');
    const end = parseIstDateTimeToUtcIso(bDate, '23:59');
    if (!start.ok || !end.ok) {
      setError('Enter valid YYYY-MM-DD IST date for blackout.');
      return;
    }
    setBlackouts((prev) => [
      ...prev,
      { startDate: start.iso, endDate: end.iso, reason: bReason.trim() },
    ]);
    setBReason('');
    setError(null);
  };

  const handleSaveRules = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adminApi.upsertRule({
        hostelId: targetHostelId,
        curfewStartTime: curfewStart.trim(),
        curfewEndTime: curfewEnd.trim(),
        maxOutingHours: Number(maxOutingHours),
        maxLeaveDays: Number(maxLeaveDays),
        maxActivePassesPerStudent: Number(maxActivePasses),
        exitGraceMinutes: Number(exitGrace),
        returnGraceMinutes: Number(returnGrace),
        allowStudentEmergencyBypassCurfew: bypassCurfew,
        blackoutDates: blackouts,
      });
      setRule(res.rule);
      setNotice('Gate pass rules updated and audited.');
    } catch (err: unknown) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to save gate pass rules');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScreenScrollContainer
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void loadRules()} />}
    >
      <SurfaceCard>
        <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Policy Target</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          <ChipButton
            label="Global Default"
            selected={targetHostelId === null}
            onPress={() => setTargetHostelId(null)}
            testID="admin-rule-global"
          />
          {hostels.map((h) => (
            <ChipButton
              key={h.id}
              label={h.code}
              selected={targetHostelId === h.id}
              onPress={() => setTargetHostelId(h.id)}
              testID={`admin-rule-${h.code}`}
            />
          ))}
        </ScrollView>
      </SurfaceCard>

      {notice ? <StateBanner tone="success" message={notice} testID="admin-rules-notice" /> : null}
      {error ? <StateBanner tone="error" message={error} testID="admin-rules-error" /> : null}

      {loading && !rule ? (
        <LoadingState message="Loading gate pass rule configuration..." />
      ) : (
        <>
          <SurfaceCard>
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
              Curfew &amp; Limits (IST)
            </Text>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <FormField
                  label="Curfew Start (HH:mm)"
                  value={curfewStart}
                  onChangeText={setCurfewStart}
                  testID="rule-curfew-start"
                />
              </View>
              <View style={{ flex: 1 }}>
                <FormField
                  label="Curfew End (HH:mm)"
                  value={curfewEnd}
                  onChangeText={setCurfewEnd}
                  testID="rule-curfew-end"
                />
              </View>
            </View>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <FormField
                  label="Max Outing (h)"
                  value={maxOutingHours}
                  onChangeText={setMaxOutingHours}
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1 }}>
                <FormField
                  label="Max Leave (d)"
                  value={maxLeaveDays}
                  onChangeText={setMaxLeaveDays}
                  keyboardType="numeric"
                />
              </View>
            </View>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <FormField
                  label="Max Active Passes"
                  value={maxActivePasses}
                  onChangeText={setMaxActivePasses}
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1 }}>
                <FormField
                  label="Exit Grace (m)"
                  value={exitGrace}
                  onChangeText={setExitGrace}
                  keyboardType="numeric"
                />
              </View>
            </View>
            <FormField
              label="Return Grace Before Overdue (m)"
              value={returnGrace}
              onChangeText={setReturnGrace}
              keyboardType="numeric"
            />
            <ChipButton
              label={`Emergency Bypasses Curfew: ${bypassCurfew ? 'ON' : 'OFF'}`}
              selected={bypassCurfew}
              tone="approved"
              onPress={() => setBypassCurfew((b) => !b)}
            />
          </SurfaceCard>

          <SurfaceCard>
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
              Blackout Dates ({blackouts.length})
            </Text>
            {blackouts.map((b, idx) => (
              <View key={`${b.startDate}-${idx}`} style={styles.blackoutRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.itemTitle, { color: palette.textPrimary }]}>{b.reason}</Text>
                  <Text style={[styles.meta, { color: palette.textSecondary }]}>
                    {formatIstDateTime(b.startDate)} → {formatIstDateTime(b.endDate)}
                  </Text>
                </View>
                <PrimaryButton
                  label="Remove"
                  variant="danger"
                  onPress={() => setBlackouts((prev) => prev.filter((_, i) => i !== idx))}
                />
              </View>
            ))}
            <FormField
              label="New Blackout IST Date (YYYY-MM-DD)"
              value={bDate}
              onChangeText={setBDate}
            />
            <FormField
              label="Reason"
              value={bReason}
              onChangeText={setBReason}
              placeholder="Semester Exam Lockdown"
            />
            <PrimaryButton
              label="Add Blackout Window"
              variant="secondary"
              onPress={handleAddBlackout}
            />
          </SurfaceCard>

          <PrimaryButton
            label="Save Policy Rules"
            loading={saving}
            onPress={() => void handleSaveRules()}
            testID="admin-save-rules-btn"
          />
        </>
      )}
    </ScreenScrollContainer>
  );
}

const styles = StyleSheet.create({
  chips: { gap: SPACING.sm, paddingVertical: 4 },
  row: { flexDirection: 'row', gap: SPACING.sm },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  itemTitle: { fontSize: 14, fontWeight: '700' },
  meta: { fontSize: 12 },
  blackoutRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
});
