import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/components/ui';
import type { Streak } from '../../modules/altitude-alarm';

const days = (n: number) => (n === 1 ? '1 day' : `${n} days`);

function statusLine(s: Streak) {
  if (s.today === 'done') return 'Done for today';
  if (s.today === 'broken') return 'Emergency stop today, so it starts again';
  return s.current > 0 ? 'Keep it going with your next alarm' : 'Get up for your next alarm to start one';
}

/** The wake-up streak: days in a row you walked off every alarm. Tapping it opens the wake-up stats. */
export function StreakCard(props: { streak: Streak; onPress: () => void; statsLocked: boolean }) {
  const { streak } = props;
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityLabel={`${streak.current}-day streak. Best ${days(streak.best)}. ${statusLine(streak)}`}
      accessibilityHint={props.statsLocked ? 'Wake-up stats are part of Pro' : 'Opens your wake-up stats'}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}>
      <View style={styles.row}>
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
      <View style={styles.footer}>
        <Text style={styles.link}>Wake-up stats</Text>
        {props.statsLocked && <Text style={styles.proTag}>PRO</Text>}
        <Text style={styles.link}>›</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  count: { fontSize: 40, fontWeight: '700', color: colors.primary, minWidth: 34, textAlign: 'center' },
  label: { fontSize: 17, fontWeight: '600', color: colors.text },
  status: { color: colors.muted, marginTop: 2 },
  statusDone: { color: '#1B5E20', fontWeight: '600' },
  best: { alignItems: 'center' },
  bestLabel: { fontSize: 12, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  bestValue: { fontSize: 20, fontWeight: '700', color: colors.body },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  link: { color: colors.primary, fontWeight: '600', fontSize: 15 },
  proTag: {
    color: colors.primary,
    backgroundColor: colors.primarySoft,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: 'hidden',
  },
});
