import { createContext, useContext } from 'react';
import type { ChgpsPalette } from './tokens';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface ThemeContextValue {
  preference: ThemePreference;
  resolvedScheme: 'light' | 'dark';
  palette: ChgpsPalette;
  setPreference: (next: ThemePreference) => void;
}

export const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useChgpsTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useChgpsTheme must be used inside ThemeContext.Provider');
  }
  return ctx;
}
