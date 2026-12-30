import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { ThemeContext, type ThemePreference } from '../src/theme/ThemeContext';
import { getChgpsPalette } from '../src/theme/tokens';

export default function RootLayout() {
  const systemScheme = useColorScheme();
  const [preference, setPreference] = useState<ThemePreference>('system');

  const resolvedScheme: 'light' | 'dark' =
    preference === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : preference;

  const palette = useMemo(() => getChgpsPalette(resolvedScheme), [resolvedScheme]);

  const contextValue = useMemo(
    () => ({ preference, resolvedScheme, palette, setPreference }),
    [preference, resolvedScheme, palette],
  );

  return (
    <ThemeContext.Provider value={contextValue}>
      <StatusBar style={resolvedScheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: {
            backgroundColor: palette.surface,
          },
          headerTintColor: palette.textPrimary,
          contentStyle: {
            backgroundColor: palette.canvas,
          },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'CHGPS' }} />
        <Stack.Screen name="system" options={{ title: 'System & Contracts' }} />
      </Stack>
    </ThemeContext.Provider>
  );
}
