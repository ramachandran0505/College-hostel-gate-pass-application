export interface ChgpsPalette {
  canvas: string;
  surface: string;
  elevated: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  brandPrimary: string;
  onBrandPrimary: string;
  statusApproved: string;
  statusPending: string;
  statusDanger: string;
  statusOut: string;
}

export const LIGHT_PALETTE: ChgpsPalette = {
  canvas: '#F6F8FA',
  surface: '#FFFFFF',
  elevated: '#EDF2F7',
  border: '#E2E8F0',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  brandPrimary: '#1E40AF',
  onBrandPrimary: '#FFFFFF',
  statusApproved: '#047857',
  statusPending: '#B45309',
  statusDanger: '#B91C1C',
  statusOut: '#0369A1',
};

export const DARK_PALETTE: ChgpsPalette = {
  canvas: '#0B1117',
  surface: '#151D26',
  elevated: '#1E2936',
  border: '#253241',
  textPrimary: '#F1F5F9',
  textSecondary: '#94A3B8',
  brandPrimary: '#60A5FA',
  onBrandPrimary: '#0B1117',
  statusApproved: '#34D399',
  statusPending: '#FBBF24',
  statusDanger: '#F87171',
  statusOut: '#38BDF8',
};

export function getChgpsPalette(colorScheme: 'light' | 'dark' | null | undefined): ChgpsPalette {
  return colorScheme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
}
