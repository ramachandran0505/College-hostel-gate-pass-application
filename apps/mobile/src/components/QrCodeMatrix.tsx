import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { deriveQrMatrix } from '../utils/istForm';

export interface QrCodeMatrixProps {
  value: string;
  sizePx?: number;
  quietZonePx?: number;
  testID?: string;
}

/**
 * Pure React Native vector-crisp QR renderer inside a mandatory #FFFFFF quiet-zone box.
 * Preserves dark modules on white quiet zone regardless of app Light/Dark mode.
 */
export function QrCodeMatrix({
  value,
  sizePx = 220,
  quietZonePx = 16,
  testID = 'qr-code-matrix',
}: QrCodeMatrixProps) {
  const matrix = useMemo(() => {
    try {
      return deriveQrMatrix(value);
    } catch {
      return null;
    }
  }, [value]);

  if (!matrix) {
    return (
      <View
        testID={`${testID}-error`}
        style={[
          styles.errorBox,
          { width: sizePx + quietZonePx * 2, height: sizePx + quietZonePx * 2 },
        ]}
      >
        <Text style={styles.errorText}>Invalid QR payload</Text>
      </View>
    );
  }

  const cellSize = Math.floor(sizePx / matrix.size);
  const actualBoardSize = cellSize * matrix.size;

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Gate pass cryptographic QR code"
      style={[
        styles.quietZone,
        {
          padding: quietZonePx,
          width: actualBoardSize + quietZonePx * 2,
          height: actualBoardSize + quietZonePx * 2,
        },
      ]}
    >
      <View style={{ width: actualBoardSize, height: actualBoardSize }}>
        {matrix.rows.map((row, rIdx) => (
          <View key={rIdx} style={styles.row}>
            {row.map((dark, cIdx) => (
              <View
                key={cIdx}
                style={{
                  width: cellSize,
                  height: cellSize,
                  backgroundColor: dark ? '#000000' : '#FFFFFF',
                }}
              />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  quietZone: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  row: {
    flexDirection: 'row',
  },
  errorBox: {
    backgroundColor: '#FEE2E2',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  errorText: {
    color: '#B91C1C',
    fontWeight: '700',
  },
});
