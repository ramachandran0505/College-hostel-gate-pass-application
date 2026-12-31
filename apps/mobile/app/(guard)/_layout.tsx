import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { GuardGateProvider } from '../../src/auth/GuardGateContext';
import { HeaderActions } from '../../src/components/HeaderActions';
import { useChgpsTheme } from '../../src/theme/ThemeContext';

export default function GuardTabsLayout() {
  const { palette } = useChgpsTheme();

  return (
    <GuardGateProvider>
      <Tabs
        backBehavior="history"
        screenOptions={{
          headerStyle: { backgroundColor: palette.surface },
          headerTintColor: palette.textPrimary,
          headerRight: () => <HeaderActions />,
          tabBarStyle: {
            backgroundColor: palette.surface,
            borderTopColor: palette.border,
            minHeight: 62,
            paddingBottom: 6,
            paddingTop: 4,
          },
          tabBarActiveTintColor: palette.brandPrimary,
          tabBarInactiveTintColor: palette.textSecondary,
          tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
        }}
      >
        <Tabs.Screen name="index" options={{ href: null, title: 'Guard Home' }} />
        <Tabs.Screen
          name="scan"
          options={{
            title: 'Scan QR',
            tabBarIcon: ({ color, size }) => (
              <Ionicons
                name="qr-code-outline"
                size={size}
                color={typeof color === 'string' ? color : palette.textSecondary}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="lookup"
          options={{
            title: 'Lookup',
            tabBarIcon: ({ color, size }) => (
              <Ionicons
                name="search-outline"
                size={size}
                color={typeof color === 'string' ? color : palette.textSecondary}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="movements"
          options={{
            title: 'Movements',
            tabBarIcon: ({ color, size }) => (
              <Ionicons
                name="swap-vertical-outline"
                size={size}
                color={typeof color === 'string' ? color : palette.textSecondary}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: 'Profile',
            tabBarIcon: ({ color, size }) => (
              <Ionicons
                name="person-outline"
                size={size}
                color={typeof color === 'string' ? color : palette.textSecondary}
              />
            ),
          }}
        />
      </Tabs>
    </GuardGateProvider>
  );
}
