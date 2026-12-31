import { computeResponsiveMetrics } from '../src/hooks/useResponsiveLayout';
import { getChgpsPalette } from '../src/theme/tokens';

function hexToRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = hexToRelativeLuminance(hexA);
  const l2 = hexToRelativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

describe('Responsive Metrics & Campus Slate + Emerald Contrast Tokens', () => {
  test('computes single-column and tablet breakpoints across 320dp–768dp', () => {
    const compact320 = computeResponsiveMetrics(320, 640, 1.3, true);
    expect(compact320.isCompact).toBe(true);
    expect(compact320.isTablet).toBe(false);
    expect(compact320.columns).toBe(1);
    expect(compact320.fontScale).toBe(1.3);
    expect(compact320.reduceMotion).toBe(true);

    const std393 = computeResponsiveMetrics(393, 851);
    expect(std393.isCompact).toBe(false);
    expect(std393.columns).toBe(1);
    expect(std393.contentMaxWidth).toBe(560);

    const tablet768 = computeResponsiveMetrics(768, 1024);
    expect(tablet768.isTablet).toBe(true);
    expect(tablet768.columns).toBe(2);
    expect(tablet768.contentMaxWidth).toBe(760);

    const landscape = computeResponsiveMetrics(851, 393);
    expect(landscape.isLandscape).toBe(true);
    expect(landscape.columns).toBe(2);
  });

  test('light and dark Campus Slate & Emerald Trust tokens meet WCAG AA contrast', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const p = getChgpsPalette(scheme);
      expect(contrastRatio(p.textPrimary, p.surface)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(p.textSecondary, p.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.onBrandPrimary, p.brandPrimary)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.onStatusApproved, p.statusApproved)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.onStatusDanger, p.statusDanger)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
