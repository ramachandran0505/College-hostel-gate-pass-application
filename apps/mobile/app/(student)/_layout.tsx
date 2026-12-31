import { Ionicons } from '@expo/vector-icons';
import { Tabs, useRouter } from 'expo-router';
import { Pressable } from 'react-native';
import { HeaderActions } from '../../src/components/HeaderActions';
import { useChgpsTheme } from '../../src/theme/ThemeContext';
import { MIN_TOUCH_TARGET } from '../../src/theme/tokens';

export default function StudentTabsLayout() {
  const { palette } = useChgpsTheme();
  const router = useRouter();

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
          title: 'Home',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="home-outline"
              size={size}
              color={typeof color === 'string' ? color : palette.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="request"
        options={{
          title: 'Request',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="add-circle-outline"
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
              name="list-outline"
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
      <Tabs.Screen
        name="passes/[id]"
        options={{
          href: null,
          title: 'Gate Pass Details',
          headerLeft: () => (
            <Pressable
              testID="student-detail-back-btn"
              accessibilityRole="button"
              accessibilityLabel="Back to previous screen"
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
