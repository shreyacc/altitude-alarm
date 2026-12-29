import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/components/ui';
import { formatDay, formatDuration, spokenDuration, type DayResult } from '@/lib/stats';

const PLOT_HEIGHT = 150;
const AXIS_WIDTH = 34;
const BAR_MAX_WIDTH = 24;
const GRID = '#E6E9ED';
/** Bars other than the tapped one fade to gray, so the tapped one stands out. */
const DE_EMPHASIS = '#C3C9D0';

/** Clean axis steps: seconds for short times, whole minutes beyond. */
function axis(max: number) {
  const steps = max <= 60 ? [15, 30, 60] : [60, 120, 300, 600, 900, 1800, 3600, 7200];
  const step = steps.find((s) => max / s <= 4) ?? steps[steps.length - 1];
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks: number[] = [];
  for (let t = 0; t <= top; t += step) ticks.push(t);
  return { top, ticks };
}

const tickLabel = (s: number) => (s === 0 ? '0' : s < 60 ? `${s}s` : `${s / 60}m`);

function describe(d: DayResult) {
  return d.emergency || d.seconds === null ? 'emergency stop' : `up in ${formatDuration(d.seconds)}`;
}

/** Time to reach the floor, one column per day with an alarm. Tap a column for its details. */
export function WakeChart({ days, median }: { days: DayResult[]; median: number | null }) {
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);

  const max = Math.max(1, median ?? 0, ...days.map((d) => d.seconds ?? 0));
  const { top, ticks } = axis(max);
  const plotWidth = Math.max(0, width - AXIS_WIDTH);
  const slot = days.length ? plotWidth / days.length : 0;
  const barWidth = Math.max(4, Math.min(BAR_MAX_WIDTH, slot - 6));
  const y = (seconds: number) => (seconds / top) * PLOT_HEIGHT;
  const sel = days.find((d) => d.key === selected) ?? null;

  return (
    <View>
      <View style={styles.top}>
        <Text style={styles.detail}>
          {sel ? `${formatDay(sel.first.startedAt)} · ${describe(sel)}` : 'Tap a column for that day'}
        </Text>
        {median !== null && (
          // The reference line's key: outside the plot, so it never covers a column.
          <View style={styles.key}>
            <View style={styles.keyDashes}>
              <View style={styles.dash} />
              <View style={styles.dash} />
            </View>
            <Text style={styles.keyLabel}>median {formatDuration(median)}</Text>
          </View>
        )}
      </View>

      <View style={styles.plotRow} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <View style={{ width: AXIS_WIDTH, height: PLOT_HEIGHT }}>
          {ticks.map((t) => (
            <Text key={t} style={[styles.tick, { bottom: y(t) - 7 }]}>
              {tickLabel(t)}
            </Text>
          ))}
        </View>

        <View style={{ flex: 1, height: PLOT_HEIGHT }}>
          {ticks.map((t) => (
            <View key={t} style={[styles.grid, { bottom: y(t) }]} />
          ))}
          <View style={styles.columns}>
            {days.map((d) => {
              const on = selected === null || selected === d.key;
              return (
                <Pressable
                  key={d.key}
                  onPress={() => setSelected(selected === d.key ? null : d.key)}
                  accessibilityRole="button"
                  accessibilityLabel={`${formatDay(d.first.startedAt)}: ${
                    d.seconds === null ? 'emergency stop' : `up in ${spokenDuration(d.seconds)}`
                  }`}
                  style={[styles.slot, { width: slot }]}>
                  {d.seconds === null ? (
                    <Text style={[styles.cross, !on && { opacity: 0.4 }]}>✕</Text>
                  ) : (
                    <View
                      style={[
                        styles.bar,
                        { width: barWidth, height: Math.max(2, y(d.seconds)) },
                        { backgroundColor: on ? colors.primary : DE_EMPHASIS },
                      ]}
                    />
                  )}
                </Pressable>
              );
            })}
          </View>
          {median !== null && plotWidth > 0 && (
            <View pointerEvents="none" style={[styles.reference, { bottom: y(median) }]}>
              <View style={styles.dashes}>
                {Array.from({ length: Math.floor(plotWidth / 10) }, (_, i) => (
                  <View key={i} style={styles.dash} />
                ))}
              </View>
            </View>
          )}
        </View>
      </View>

      <View style={[styles.xAxis, { marginLeft: AXIS_WIDTH }]}>
        {days.map((d) => (
          <Text key={d.key} style={[styles.xLabel, { width: slot }]}>
            {new Date(d.first.startedAt).getDate()}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  detail: { flex: 1, color: colors.body, fontWeight: '600' },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  keyDashes: { flexDirection: 'row', gap: 4 },
  keyLabel: { fontSize: 12, color: colors.muted },
  plotRow: { flexDirection: 'row', marginTop: 8 },
  tick: {
    position: 'absolute',
    right: 6,
    fontSize: 11,
    lineHeight: 14,
    color: colors.muted,
    fontVariant: ['tabular-nums'],
  },
  grid: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: GRID },
  columns: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, flexDirection: 'row' },
  slot: { height: PLOT_HEIGHT, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  cross: { color: colors.muted, fontSize: 13, fontWeight: '700', marginBottom: 2 },
  reference: { position: 'absolute', left: 0, right: 0 },
  dashes: { flexDirection: 'row', gap: 4, overflow: 'hidden' },
  dash: { width: 6, height: 1.5, backgroundColor: colors.muted },
  xAxis: { flexDirection: 'row', marginTop: 4 },
  xLabel: { fontSize: 11, color: colors.muted, textAlign: 'center', fontVariant: ['tabular-nums'] },
});
