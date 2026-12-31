import { Ionicons } from '@expo/vector-icons';
import { Tabs, useRouter } from 'expo-router';
import { Pressable } from 'react-native';
import { HeaderActions } from '../../src/components/HeaderActions';
import { useChgpsTheme } from '../../src/theme/ThemeContext';
import { MIN_TOUCH_TARGET } from '../../src/theme/tokens';

export default function AdminTabsLayout() {
  const { palette } = useChgpsTheme();
  const router = useRouter();

  return (
    <Tabs
      backBehavior="history"
      screenOptions={{
        headerStyle: { backgroundColor: palette.surface },
        headerTintColor: palette.textPrimary,
        headerRight: () => <HeaderActions extraProfileRoute="/(admin)/profile" />,
        tabBarStyle: {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
          minHeight: 62,
          paddingBottom: 6,
          paddingTop: 4,
        },
        tabBarActiveTintColor: palette.brandPrimary,
        tabBarInactiveTintColor: palette.textSecondary,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Overview',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="analytics-outline"
              size={size}
              color={typeof color === 'string' ? color : palette.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="infrastructure"
        options={{
          title: 'Hostels',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="business-outline"
              size={size}
              color={typeof color === 'string' ? color : palette.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="users"
        options={{
          title: 'Users',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="people-outline"
              size={size}
              color={typeof color === 'string' ? color : palette.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="rules"
        options={{
          title: 'Rules',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="options-outline"
              size={size}
              color={typeof color === 'string' ? color : palette.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="audit"
        options={{
          title: 'Audit',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="shield-checkmark-outline"
              size={size}
              color={typeof color === 'string' ? color : palette.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          href: null,
          title: 'Admin Profile & Settings',
          headerLeft: () => (
            <Pressable
              testID="admin-profile-back-btn"
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={() => router.back()}
              style={{
                minWidth: MIN_TOUCH_TARGET,
                minHeight: MIN_TOUCH_TARGET,
                justifyContent: 'center',
                paddingLeft: 12,
              }}
            >
              <Ionicons name="arrow-back" size={24} color={palette.textPrimary} />
            </Pressable>
          ),
        }}
      />
    </Tabs>
  );
}
