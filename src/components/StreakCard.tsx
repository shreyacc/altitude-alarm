import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/components/ui';
import type { Streak } from '../../modules/altitude-alarm';

const days = (n: number) => (n === 1 ? '1 day' : `${n} days`);

function statusLine(s: Streak) {
  if (s.today === 'done') return 'Done for today';
  if (s.today === 'broken') return 'Emergency stop today, so it starts again';
  return s.current > 0 ? 'Keep it going with your next alarm' : 'Get up for your next alarm to start one';
}

/** The wake-up streak: days in a row you walked off every alarm. */
export function StreakCard({ streak }: { streak: Streak }) {
  return (
    <View
      style={styles.card}
      accessible
      accessibilityLabel={`${streak.current}-day streak. Best ${days(streak.best)}. ${statusLine(streak)}`}>
      <Text style={styles.count}>{streak.current}</Text>
      <View style={{ flex: 1 }}>
        <Text style={styles.label}>day streak</Text>
        <Text style={[styles.status, streak.today === 'done' && styles.statusDone]}>{statusLine(streak)}</Text>
      </View>
      <View style={styles.best}>
        <Text style={styles.bestLabel}>Best</Text>
        <Text style={styles.bestValue}>{streak.best}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  count: { fontSize: 40, fontWeight: '700', color: colors.primary, minWidth: 34, textAlign: 'center' },
  label: { fontSize: 17, fontWeight: '600', color: colors.text },
  status: { color: colors.muted, marginTop: 2 },
  statusDone: { color: '#1B5E20', fontWeight: '600' },
  best: { alignItems: 'center' },
  bestLabel: { fontSize: 12, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  bestValue: { fontSize: 20, fontWeight: '700', color: colors.body },
});
