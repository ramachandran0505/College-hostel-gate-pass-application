import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { HeaderActions } from '../../src/components/HeaderActions';
import { useChgpsTheme } from '../../src/theme/ThemeContext';

export default function WardenTabsLayout() {
  const { palette } = useChgpsTheme();

  return (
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
      <Tabs.Screen
        name="index"
        options={{
          title: 'Queue',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="checkmark-done-circle-outline"
              size={size}
              color={typeof color === 'string' ? color : palette.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="outside"
        options={{
          title: 'Outside',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="walk-outline"
              size={size}
              color={typeof color === 'string' ? color : palette.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: 'History',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="time-outline"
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
  );
}
