import type { PassStatus } from '@chgps/shared';
import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import { useChgpsTheme } from '../../theme/ThemeContext';
import { MIN_TOUCH_TARGET, RADII, SPACING } from '../../theme/tokens';

export function ScreenScrollContainer({
  children,
  refreshControl,
}: {
  children: ReactNode;
  refreshControl?: React.ComponentProps<typeof ScrollView>['refreshControl'];
}) {
  const { palette } = useChgpsTheme();
  const { contentMaxWidth, isCompact } = useResponsiveLayout();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.canvas }}
      contentContainerStyle={{
        padding: isCompact ? SPACING.md : SPACING.lg,
        paddingBottom: SPACING.xl + 16,
        alignItems: 'center',
      }}
      keyboardShouldPersistTaps="handled"
      refreshControl={refreshControl}
    >
      <View style={{ width: '100%', maxWidth: contentMaxWidth, gap: SPACING.md }}>{children}</View>
    </ScrollView>
  );
}

export function SurfaceCard({
  children,
  elevated = false,
  testID,
}: {
  children: ReactNode;
  elevated?: boolean;
  testID?: string;
}) {
  const { palette } = useChgpsTheme();
  return (
    <View
      testID={testID}
      style={[
        styles.card,
        {
          backgroundColor: elevated ? palette.elevated : palette.surface,
          borderColor: palette.border,
        },
      ]}
    >
      {children}
    </View>
  );
}

export function PrimaryButton({
  label,
  onPress,
  loading = false,
  disabled = false,
  variant = 'primary',
  icon,
  testID,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger' | 'approved';
  icon?: keyof typeof Ionicons.glyphMap;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const { palette } = useChgpsTheme();
  const { reduceMotion } = useResponsiveLayout();
  const isDisabled = disabled || loading;

  const bgColor =
    variant === 'primary'
      ? palette.brandPrimary
      : variant === 'danger'
        ? palette.statusDanger
        : variant === 'approved'
          ? palette.statusApproved
          : palette.elevated;
  const fgColor =
    variant === 'primary'
      ? palette.onBrandPrimary
      : variant === 'danger'
        ? palette.onStatusDanger
        : variant === 'approved'
          ? palette.onStatusApproved
          : palette.textPrimary;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.buttonBase,
        {
          backgroundColor: bgColor,
          borderColor: variant === 'secondary' ? palette.border : bgColor,
          borderWidth: variant === 'secondary' ? 1 : 0,
          opacity: isDisabled ? 0.55 : pressed && !reduceMotion ? 0.85 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fgColor} />
      ) : (
        <View style={styles.buttonContent}>
          {icon ? <Ionicons name={icon} size={18} color={fgColor} /> : null}
          <Text style={[styles.buttonText, { color: fgColor }]} numberOfLines={2}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export function ChipButton({
  label,
  selected,
  onPress,
  tone = 'brand',
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  tone?: 'brand' | 'danger' | 'approved';
  testID?: string;
}) {
  const { palette } = useChgpsTheme();
  const activeBg =
    tone === 'danger'
      ? palette.statusDanger
      : tone === 'approved'
        ? palette.statusApproved
        : palette.brandPrimary;
  const activeFg =
    tone === 'danger'
      ? palette.onStatusDanger
      : tone === 'approved'
        ? palette.onStatusApproved
        : palette.onBrandPrimary;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? activeBg : palette.elevated,
          borderColor: selected ? activeBg : palette.border,
        },
      ]}
    >
      <Text style={[styles.chipText, { color: selected ? activeFg : palette.textPrimary }]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function FormField({
  label,
  error,
  helper,
  testID,
  ...inputProps
}: TextInputProps & {
  label: string;
  error?: string | null;
  helper?: string;
  testID?: string;
}) {
  const { palette } = useChgpsTheme();
  return (
    <View style={styles.fieldWrap}>
      <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>{label}</Text>
      <TextInput
        testID={testID}
        placeholderTextColor={palette.textSecondary}
        style={[
          styles.input,
          {
            backgroundColor: palette.elevated,
            borderColor: error ? palette.statusDanger : palette.border,
            color: palette.textPrimary,
            minHeight: inputProps.multiline ? 88 : MIN_TOUCH_TARGET,
            textAlignVertical: inputProps.multiline ? 'top' : 'center',
          },
        ]}
        {...inputProps}
      />
      {error ? (
        <Text style={[styles.fieldError, { color: palette.statusDanger }]}>{error}</Text>
      ) : helper ? (
        <Text style={[styles.fieldHelper, { color: palette.textSecondary }]}>{helper}</Text>
      ) : null}
    </View>
  );
}

export function StateBanner({
  tone,
  message,
  actionLabel,
  onAction,
  testID,
}: {
  tone: 'info' | 'success' | 'warning' | 'error' | 'offline';
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  testID?: string;
}) {
  const { palette } = useChgpsTheme();
  const color =
    tone === 'success'
      ? palette.statusApproved
      : tone === 'error'
        ? palette.statusDanger
        : tone === 'warning' || tone === 'offline'
          ? palette.statusPending
          : palette.brandPrimary;

  const bg =
    tone === 'success'
      ? palette.approvedSoft
      : tone === 'error'
        ? palette.dangerSoft
        : tone === 'warning' || tone === 'offline'
          ? palette.pendingSoft
          : palette.brandSoft;

  const iconName: keyof typeof Ionicons.glyphMap =
    tone === 'success'
      ? 'checkmark-circle'
      : tone === 'error'
        ? 'alert-circle'
        : tone === 'offline'
          ? 'cloud-offline'
          : tone === 'warning'
            ? 'warning'
            : 'information-circle';

  return (
    <View
      testID={testID}
      accessibilityLiveRegion="polite"
      style={[styles.banner, { backgroundColor: bg, borderColor: color }]}
    >
      <View style={styles.bannerHeader}>
        <Ionicons name={iconName} size={20} color={color} />
        <Text style={[styles.bannerText, { color }]}>{message}</Text>
      </View>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={[styles.bannerRetryBtn, { borderColor: color }]}
        >
          <Text style={[styles.bannerRetryText, { color }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function LoadingState({ message = 'Loading data...' }: { message?: string }) {
  const { palette } = useChgpsTheme();
  return (
    <SurfaceCard>
      <View style={styles.centeredBlock}>
        <ActivityIndicator size="large" color={palette.brandPrimary} />
        <Text style={[styles.secondaryText, { color: palette.textSecondary }]}>{message}</Text>
      </View>
    </SurfaceCard>
  );
}

export function EmptyState({
  icon = 'document-text-outline',
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { palette } = useChgpsTheme();
  return (
    <SurfaceCard>
      <View style={styles.centeredBlock}>
        <Ionicons name={icon} size={34} color={palette.textSecondary} />
        <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>{title}</Text>
        <Text style={[styles.emptyDesc, { color: palette.textSecondary }]}>{description}</Text>
        {actionLabel && onAction ? (
          <View style={{ width: '100%', marginTop: SPACING.sm }}>
            <PrimaryButton label={actionLabel} onPress={onAction} variant="secondary" />
          </View>
        ) : null}
      </View>
    </SurfaceCard>
  );
}

export function PassStatusBadge({
  status,
  isLateReturn = false,
  lateByMinutes = 0,
  passType,
}: {
  status: PassStatus;
  isLateReturn?: boolean;
  lateByMinutes?: number;
  passType?: 'OUTING' | 'LEAVE' | 'EMERGENCY';
}) {
  const { palette } = useChgpsTheme();

  const badgeMeta: Record<
    PassStatus,
    { label: string; bg: string; fg: string; icon: keyof typeof Ionicons.glyphMap }
  > = {
    PENDING: {
      label: 'Pending Review',
      bg: palette.pendingSoft,
      fg: palette.statusPending,
      icon: 'time',
    },
    APPROVED: {
      label: 'Approved',
      bg: palette.approvedSoft,
      fg: palette.statusApproved,
      icon: 'checkmark-circle',
    },
    REJECTED: {
      label: 'Rejected',
      bg: palette.dangerSoft,
      fg: palette.statusDanger,
      icon: 'close-circle',
    },
    CANCELLED: {
      label: 'Cancelled',
      bg: palette.neutralBadgeBg,
      fg: palette.neutralBadgeText,
      icon: 'ban',
    },
    CHECKED_OUT: {
      label: 'Outside Campus',
      bg: palette.outSoft,
      fg: palette.statusOut,
      icon: 'exit',
    },
    OVERDUE: {
      label: 'Overdue',
      bg: palette.dangerSoft,
      fg: palette.statusDanger,
      icon: 'warning',
    },
    COMPLETED: {
      label: 'Completed',
      bg: palette.approvedSoft,
      fg: palette.statusApproved,
      icon: 'checkmark-done',
    },
    EXPIRED: {
      label: 'Expired',
      bg: palette.neutralBadgeBg,
      fg: palette.neutralBadgeText,
      icon: 'hourglass',
    },
  };

  const meta = badgeMeta[status];

  return (
    <View style={styles.badgeGroup}>
      {passType === 'EMERGENCY' ? (
        <View style={[styles.semanticPill, { backgroundColor: palette.dangerSoft }]}>
          <Ionicons name="alert" size={13} color={palette.statusDanger} />
          <Text style={[styles.semanticPillText, { color: palette.statusDanger }]}>EMERGENCY</Text>
        </View>
      ) : null}
      <View style={[styles.semanticPill, { backgroundColor: meta.bg }]}>
        <Ionicons name={meta.icon} size={13} color={meta.fg} />
        <Text style={[styles.semanticPillText, { color: meta.fg }]}>{meta.label}</Text>
      </View>
      {isLateReturn && status === 'COMPLETED' ? (
        <View style={[styles.semanticPill, { backgroundColor: palette.pendingSoft }]}>
          <Ionicons name="time" size={13} color={palette.statusPending} />
          <Text style={[styles.semanticPillText, { color: palette.statusPending }]}>
            {lateByMinutes > 0 ? `Late Return (+${lateByMinutes}m)` : 'Late Return'}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  confirmVariant = 'danger',
  busy = false,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmVariant?: 'primary' | 'danger' | 'approved';
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { palette } = useChgpsTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.modalBackdrop}>
        <View
          style={[
            styles.modalBox,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.modalTitle, { color: palette.textPrimary }]}>{title}</Text>
          <Text style={[styles.modalMessage, { color: palette.textSecondary }]}>{message}</Text>
          <View style={styles.modalActions}>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                label={cancelLabel}
                onPress={onCancel}
                variant="secondary"
                disabled={busy}
                testID="dialog-cancel-btn"
              />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                label={confirmLabel}
                onPress={onConfirm}
                variant={confirmVariant}
                loading={busy}
                testID="dialog-confirm-btn"
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  buttonBase: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  chip: {
    minHeight: 40,
    paddingHorizontal: SPACING.md,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  fieldWrap: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  input: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  fieldError: {
    fontSize: 12,
    fontWeight: '600',
  },
  fieldHelper: {
    fontSize: 12,
  },
  banner: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  bannerHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  bannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  bannerRetryBtn: {
    minHeight: 40,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: SPACING.md,
    justifyContent: 'center',
  },
  bannerRetryText: {
    fontSize: 13,
    fontWeight: '700',
  },
  centeredBlock: {
    alignItems: 'center',
    paddingVertical: SPACING.lg,
    gap: SPACING.sm,
  },
  secondaryText: {
    fontSize: 14,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyDesc: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  badgeGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  semanticPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
  },
  semanticPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  modalBox: {
    width: '100%',
    maxWidth: 420,
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  modalMessage: {
    fontSize: 14,
    lineHeight: 20,
  },
  modalActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
});
