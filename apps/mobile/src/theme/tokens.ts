export interface ChgpsPalette {
  canvas: string;
  surface: string;
  elevated: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  brandPrimary: string;
  onBrandPrimary: string;
  brandSoft: string;
  statusApproved: string;
  onStatusApproved: string;
  approvedSoft: string;
  statusPending: string;
  onStatusPending: string;
  pendingSoft: string;
  statusDanger: string;
  onStatusDanger: string;
  dangerSoft: string;
  statusOut: string;
  onStatusOut: string;
  outSoft: string;
  neutralBadgeBg: string;
  neutralBadgeText: string;
}

export const LIGHT_PALETTE: ChgpsPalette = {
  canvas: '#F6F8FA',
  surface: '#FFFFFF',
  elevated: '#EDF2F7',
  border: '#CBD5E1',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  brandPrimary: '#1E40AF',
  onBrandPrimary: '#FFFFFF',
  brandSoft: '#DBEAFE',
  statusApproved: '#047857',
  onStatusApproved: '#FFFFFF',
  approvedSoft: '#D1FAE5',
  statusPending: '#B45309',
  onStatusPending: '#FFFFFF',
  pendingSoft: '#FEF3C7',
  statusDanger: '#B91C1C',
  onStatusDanger: '#FFFFFF',
  dangerSoft: '#FEE2E2',
  statusOut: '#0369A1',
  onStatusOut: '#FFFFFF',
  outSoft: '#E0F2FE',
  neutralBadgeBg: '#E2E8F0',
  neutralBadgeText: '#334155',
};

export const DARK_PALETTE: ChgpsPalette = {
  canvas: '#0B1117',
  surface: '#151D26',
  elevated: '#1E2936',
  border: '#2B3A4A',
  textPrimary: '#F1F5F9',
  textSecondary: '#94A3B8',
  brandPrimary: '#60A5FA',
  onBrandPrimary: '#0B1117',
  brandSoft: '#172554',
  statusApproved: '#34D399',
  onStatusApproved: '#0B1117',
  approvedSoft: '#064E3B',
  statusPending: '#FBBF24',
  onStatusPending: '#0B1117',
  pendingSoft: '#451A03',
  statusDanger: '#F87171',
  onStatusDanger: '#0B1117',
  dangerSoft: '#450A0A',
  statusOut: '#38BDF8',
  onStatusOut: '#0B1117',
  outSoft: '#082F49',
  neutralBadgeBg: '#273545',
  neutralBadgeText: '#CBD5E1',
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
} as const;

export const RADII = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export const MIN_TOUCH_TARGET = 48;

export function getChgpsPalette(colorScheme: 'light' | 'dark' | null | undefined): ChgpsPalette {
  return colorScheme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
}
