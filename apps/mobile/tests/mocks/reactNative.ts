export function useWindowDimensions() {
  return { width: 393, height: 851 };
}

export const AccessibilityInfo = {
  isReduceMotionEnabled: async () => false,
  addEventListener: () => ({ remove: () => undefined }),
};

export const PixelRatio = {
  getFontScale: () => 1,
};
