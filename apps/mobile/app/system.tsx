import { ERROR_CODES, PASS_TYPES, USER_ROLES } from '@chgps/shared';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useChgpsTheme } from '../src/theme/ThemeContext';

export default function SystemContractsScreen() {
  const { palette } = useChgpsTheme();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.canvas }]} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.container}>
        <View
          testID="system-contracts-card"
          style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
        >
          <Text style={[styles.title, { color: palette.textPrimary }]}>
            Shared Workspace Contracts
          </Text>
          <Text style={[styles.label, { color: palette.textSecondary }]}>
            RBAC Roles ({USER_ROLES.length})
          </Text>
          <Text style={[styles.value, { color: palette.textPrimary }]}>
            {USER_ROLES.join(', ')}
          </Text>

          <Text style={[styles.label, { color: palette.textSecondary }]}>
            Gate Pass Types ({PASS_TYPES.length})
          </Text>
          <Text style={[styles.value, { color: palette.textPrimary }]}>
            {PASS_TYPES.join(', ')}
          </Text>

          <Text style={[styles.label, { color: palette.textSecondary }]}>
            Canonical Error Codes ({Object.keys(ERROR_CODES).length})
          </Text>
          <Text style={[styles.mono, { color: palette.textSecondary }]}>
            {Object.keys(ERROR_CODES).slice(0, 8).join(', ')}...
          </Text>

          <Pressable
            testID="back-home-btn"
            accessibilityRole="button"
            accessibilityLabel="Go back to CHGPS Home"
            onPress={() => router.back()}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: palette.brandPrimary, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={[styles.buttonText, { color: palette.onBrandPrimary }]}>
              Back to Foundation Home
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { padding: 20, gap: 16 },
  card: { borderRadius: 16, borderWidth: 1, padding: 20, gap: 10 },
  title: { fontSize: 20, fontWeight: '700' },
  label: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', marginTop: 4 },
  value: { fontSize: 14, fontWeight: '500' },
  mono: { fontSize: 12, fontFamily: 'monospace' },
  button: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 12,
  },
  buttonText: { fontSize: 15, fontWeight: '700' },
});
