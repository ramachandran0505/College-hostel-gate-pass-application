import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { getHomeRouteForRole, useAuth } from '../src/auth/AuthContext';
import { useChgpsTheme } from '../src/theme/ThemeContext';

export default function AuthGateScreen() {
  const { initializing, user } = useAuth();
  const { palette } = useChgpsTheme();

  if (initializing) {
    return (
      <View
        testID="auth-restoring-screen"
        style={[styles.center, { backgroundColor: palette.canvas }]}
      >
        <ActivityIndicator size="large" color={palette.brandPrimary} />
        <Text style={[styles.text, { color: palette.textSecondary }]}>
          Restoring secure CHGPS session...
        </Text>
      </View>
    );
  }

  if (!user) {
    return <Redirect href="/(auth)/login" />;
  }

  if (user.mustChangePassword) {
    return <Redirect href="/(auth)/change-password" />;
  }

  return <Redirect href={getHomeRouteForRole(user.role)} />;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  text: { fontSize: 15, fontWeight: '500' },
});
