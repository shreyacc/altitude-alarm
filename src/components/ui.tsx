import { Pressable, StyleSheet, Text, View } from 'react-native';

import { pressureToAltitude } from '@/lib/altitude';

export const colors = {
  background: '#F4F6F8',
  card: '#fff',
  border: '#D5DAE0',
  text: '#111',
  body: '#222',
  muted: '#666',
  primary: '#0B5CAD',
  primarySoft: '#E8EEF5',
  danger: '#B71C1C',
  warnBg: '#FFF4E5',
  warnText: '#8A4B00',
};

export function Button(props: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  danger?: boolean;
  small?: boolean;
  flex?: boolean;
}) {
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        props.secondary && styles.buttonSecondary,
        props.danger && styles.buttonDanger,
        props.small && styles.buttonSmall,
        props.flex && { flex: 1 },
        (pressed || props.disabled) && { opacity: 0.5 },
      ]}>
      <Text
        style={[
          styles.buttonText,
          props.secondary && styles.buttonTextSecondary,
          props.danger && styles.buttonTextDanger,
        ]}>
        {props.title}
      </Text>
    </Pressable>
  );
}

/** The live barometer reading, so you can see it respond as you move between floors. */
export function BarometerCard(props: { available: boolean | null; pressure: number | null }) {
  return (
    <View style={styles.baroCard}>
      <Text style={styles.baroLabel}>Barometer</Text>
      {props.available === false ? (
        <Text style={{ color: colors.danger }}>Not available on this phone</Text>
      ) : props.pressure === null ? (
        <Text style={{ color: colors.muted }}>Waiting…</Text>
      ) : (
        <Text style={styles.baroValue}>
          {props.pressure.toFixed(2)} hPa
          <Text style={{ color: colors.muted }}>  ·  ≈ {pressureToAltitude(props.pressure).toFixed(1)} m</Text>
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  button: { backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  buttonSecondary: { backgroundColor: colors.primarySoft },
  buttonDanger: { backgroundColor: '#FDECEC' },
  buttonSmall: { paddingVertical: 8, paddingHorizontal: 14, marginTop: 0 },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  buttonTextSecondary: { color: colors.primary },
  buttonTextDanger: { color: colors.danger },
  baroCard: {
    backgroundColor: colors.card,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  baroLabel: { fontSize: 14, fontWeight: '600', color: '#444' },
  baroValue: { fontSize: 17, fontWeight: '600', color: colors.text },
});
