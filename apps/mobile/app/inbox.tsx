import { formatIstDateTime, type NotificationDto } from '@chgps/shared';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { ApiClientError, meApi } from '../src/api/client';
import {
  ChipButton,
  EmptyState,
  LoadingState,
  PrimaryButton,
  ScreenScrollContainer,
  StateBanner,
  SurfaceCard,
} from '../src/components/ui/Primitives';
import { useRealtime } from '../src/realtime/RealtimeContext';
import { useChgpsTheme } from '../src/theme/ThemeContext';
import { RADII, SPACING } from '../src/theme/tokens';

export default function NotificationInboxScreen() {
  const { palette } = useChgpsTheme();
  const { realtimeTick, refreshUnreadCount, openAuthorizedNotificationTarget } = useRealtime();

  const [items, setItems] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadInbox = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await meApi.listNotifications({ page: 1, limit: 50, unreadOnly });
        setItems(res.data.notifications);
        setUnreadCount(res.data.unreadCount);
      } catch (err: unknown) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load notifications');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [unreadOnly],
  );

  useEffect(() => {
    void loadInbox();
  }, [loadInbox, realtimeTick]);

  const handleMarkRead = async (notif: NotificationDto) => {
    if (!notif.isRead) {
      try {
        await meApi.markNotificationRead(notif.id);
        setItems((prev) => prev.map((x) => (x.id === notif.id ? { ...x, isRead: true } : x)));
        setUnreadCount((c) => Math.max(0, c - 1));
        void refreshUnreadCount();
      } catch {
        // Keep UI usable even if read sync fails momentarily.
      }
    }
    openAuthorizedNotificationTarget(notif.data);
  };

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    try {
      await meApi.markAllNotificationsRead();
      setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
      setUnreadCount(0);
      await refreshUnreadCount();
    } catch (err: unknown) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to mark all as read');
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <ScreenScrollContainer
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void loadInbox(true)} />
      }
    >
      <SurfaceCard>
        <View style={styles.topRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: palette.textPrimary }]}>Notifications</Text>
            <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
              {unreadCount} unread message(s)
            </Text>
          </View>
          <View style={styles.chips}>
            <ChipButton
              label="All"
              selected={!unreadOnly}
              onPress={() => setUnreadOnly(false)}
              testID="inbox-filter-all"
            />
            <ChipButton
              label="Unread"
              selected={unreadOnly}
              onPress={() => setUnreadOnly(true)}
              testID="inbox-filter-unread"
            />
          </View>
        </View>
        {unreadCount > 0 ? (
          <PrimaryButton
            label="Mark All Read"
            onPress={() => void handleMarkAllRead()}
            loading={markingAll}
            variant="secondary"
            testID="inbox-mark-all-btn"
          />
        ) : null}
      </SurfaceCard>

      {error ? (
        <StateBanner
          tone="error"
          message={error}
          actionLabel="Retry"
          onAction={() => void loadInbox()}
        />
      ) : null}

      {loading ? (
        <LoadingState message="Loading notifications..." />
      ) : items.length === 0 ? (
        <EmptyState
          icon="notifications-off-outline"
          title={unreadOnly ? 'No Unread Notifications' : 'Inbox Empty'}
          description="Pass approvals, gate exit/return alerts, and overdue reminders appear here."
        />
      ) : (
        items.map((notif) => (
          <Pressable
            key={notif.id}
            testID={`inbox-item-${notif.id}`}
            onPress={() => void handleMarkRead(notif)}
            style={[
              styles.itemCard,
              {
                backgroundColor: notif.isRead ? palette.surface : palette.elevated,
                borderColor: notif.isRead ? palette.border : palette.brandPrimary,
              },
            ]}
          >
            <View style={styles.itemHeader}>
              <Text style={[styles.itemTitle, { color: palette.textPrimary }]}>{notif.title}</Text>
              {!notif.isRead ? (
                <View style={[styles.unreadDot, { backgroundColor: palette.brandPrimary }]} />
              ) : null}
            </View>
            <Text style={[styles.itemBody, { color: palette.textSecondary }]}>{notif.body}</Text>
            <Text style={[styles.itemTime, { color: palette.textSecondary }]}>
              {formatIstDateTime(notif.createdAt)}
            </Text>
          </Pressable>
        ))
      )}
    </ScreenScrollContainer>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 13,
  },
  chips: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  itemCard: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING.lg,
    gap: 6,
  },
  itemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  itemTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
  },
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  itemBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  itemTime: {
    fontSize: 12,
  },
});
