import { useEffect, useState } from 'react';
import { AccessibilityInfo, PixelRatio, useWindowDimensions } from 'react-native';

export interface ResponsiveMetrics {
  width: number;
  height: number;
  isCompact: boolean;
  isTablet: boolean;
  isLandscape: boolean;
  columns: 1 | 2;
  contentMaxWidth: number;
  fontScale: number;
  reduceMotion: boolean;
}

export function computeResponsiveMetrics(
  width: number,
  height: number,
  fontScale = 1,
  reduceMotion = false,
): ResponsiveMetrics {
  const isLandscape = width > height;
  const isCompact = width < 360;
  const isTablet = width >= 600;
  const columns: 1 | 2 = width >= 600 ? 2 : 1;
  const contentMaxWidth = isTablet ? 760 : 560;

  return {
    width,
    height,
    isCompact,
    isTablet,
    isLandscape,
    columns,
    contentMaxWidth,
    fontScale,
    reduceMotion,
  };
}

export function useResponsiveLayout(): ResponsiveMetrics {
  const { width, height } = useWindowDimensions();
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduceMotion(Boolean(enabled));
      })
      .catch(() => undefined);

    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      setReduceMotion(Boolean(enabled));
    });
    return () => {
      active = false;
      sub?.remove?.();
    };
  }, []);

  return computeResponsiveMetrics(width, height, PixelRatio.getFontScale(), reduceMotion);
}
