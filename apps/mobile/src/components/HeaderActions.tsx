import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRealtime } from '../realtime/RealtimeContext';
import { useChgpsTheme } from '../theme/ThemeContext';
import { MIN_TOUCH_TARGET } from '../theme/tokens';

export function HeaderActions({ extraProfileRoute }: { extraProfileRoute?: string }) {
  const router = useRouter();
  const { palette } = useChgpsTheme();
  const { unreadCount, socketConnected } = useRealtime();

  return (
    <View style={styles.row}>
      <View
        accessible
        accessibilityLabel={socketConnected ? 'Realtime connected' : 'Realtime disconnected'}
        style={[
          styles.dot,
          { backgroundColor: socketConnected ? palette.statusApproved : palette.textSecondary },
        ]}
      />
      <Pressable
        testID="header-inbox-btn"
        accessibilityRole="button"
        accessibilityLabel={`Notification inbox, ${unreadCount} unread`}
        onPress={() => router.push('/inbox')}
        style={styles.iconBtn}
      >
        <Ionicons name="notifications-outline" size={22} color={palette.textPrimary} />
        {unreadCount > 0 ? (
          <View style={[styles.badge, { backgroundColor: palette.statusDanger }]}>
            <Text style={[styles.badgeText, { color: palette.onStatusDanger }]}>
              {unreadCount > 99 ? '99+' : unreadCount}
            </Text>
          </View>
        ) : null}
      </Pressable>
      {extraProfileRoute ? (
        <Pressable
          testID="header-profile-btn"
          accessibilityRole="button"
          accessibilityLabel="Account profile and settings"
          onPress={() => router.push(extraProfileRoute as never)}
          style={styles.iconBtn}
        >
          <Ionicons name="person-circle-outline" size={24} color={palette.textPrimary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 4,
  },
  iconBtn: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: 6,
    right: 6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
});
