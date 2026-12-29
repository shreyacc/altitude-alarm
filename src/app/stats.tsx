import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, colors } from '@/components/ui';
import { WakeChart } from '@/components/WakeChart';
import { byDay, formatDay, formatDuration, realWakes, summarize, timeToFloor } from '@/lib/stats';
import { formatClock } from '@/lib/time';
import { usePro } from '@/pro/ProProvider';
import AltitudeAlarm, { type Wake } from '../../modules/altitude-alarm';

const CHART_DAYS = 14;
const SUMMARY_DAYS = 30;
const HISTORY_ROWS = 30;

/** Pro: how quickly you got up, day by day. */
export default function StatsScreen() {
  const insets = useSafeAreaInsets();
  const pro = usePro();
  const [wakes, setWakes] = useState<Wake[]>(() => AltitudeAlarm?.getWakeLog() ?? []);
  const [now, setNow] = useState(() => Date.now());

  useFocusEffect(
    useCallback(() => {
      setWakes(AltitudeAlarm?.getWakeLog() ?? []);
      setNow(Date.now());
    }, []),
  );

  const locked = !pro.isPro && pro.status !== 'loading';
  const days = byDay(wakes).slice(-CHART_DAYS);
  const summary = summarize(wakes, now, SUMMARY_DAYS);
  const history = realWakes(wakes).slice(-HISTORY_ROWS).reverse();

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button">
          <Text style={styles.headerLink}>‹ Back</Text>
        </Pressable>
        <Text style={styles.h1}>Wake-up stats</Text>
        <View style={{ minWidth: 60 }} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        {locked ? (
          <View style={styles.card}>
            <Text style={styles.h2}>Part of Altitude Alarm Pro</Text>
            <Text style={styles.muted}>
              See how quickly you get out of bed each morning, your fastest wake-up, and every alarm
              you walked off.
            </Text>
            <Button title="Get Pro" onPress={() => router.push('/pro')} />
          </View>
        ) : history.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.h2}>No wake-ups yet</Text>
            <Text style={styles.muted}>Your stats appear here after your first alarm rings.</Text>
          </View>
        ) : (
          <>
            <Text style={styles.sectionLabel}>Last {SUMMARY_DAYS} days</Text>
            <View style={styles.tiles}>
              <Tile
                label="Usual time to get up"
                value={summary.median === null ? '–' : formatDuration(summary.median)}
                note="median"
              />
              <Tile label="Fastest" value={summary.fastest === null ? '–' : formatDuration(summary.fastest)} />
              <Tile
                label="Walked off"
                value={`${summary.walkedOff} of ${summary.total}`}
                note={summary.emergencies === 1 ? '1 emergency stop' : `${summary.emergencies} emergency stops`}
              />
            </View>

            <View style={styles.card}>
              <Text style={styles.h2}>Time to get up</Text>
              <Text style={styles.muted}>
                From the alarm ringing to reaching your floor, without the cooldown. The last{' '}
                {CHART_DAYS} days with an alarm; ✕ is an emergency stop.
              </Text>
              <WakeChart days={days} median={summary.median} />
            </View>

            <View style={styles.card}>
              <Text style={styles.h2}>Recent wake-ups</Text>
              {history.map((w) => {
                const t = timeToFloor(w);
                const d = new Date(w.startedAt);
                return (
                  <View key={`${w.startedAt}`} style={styles.historyRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.label}>{formatDay(w.startedAt)}</Text>
                      <Text style={styles.muted}>{formatClock(d.getHours(), d.getMinutes())}</Text>
                    </View>
                    <Text style={[styles.historyValue, t === null && styles.historyEmergency]}>
                      {t === null ? '✕ Emergency stop' : `Up in ${formatDuration(t)}`}
                    </Text>
                  </View>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Tile(props: { label: string; value: string; note?: string }) {
  return (
    <View style={styles.tile}>
      <Text style={styles.tileLabel}>{props.label}</Text>
      <Text style={styles.tileValue} adjustsFontSizeToFit numberOfLines={1}>
        {props.value}
      </Text>
      {props.note && <Text style={styles.tileNote}>{props.note}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerLink: { color: colors.primary, fontSize: 16, fontWeight: '600', minWidth: 60 },
  h1: { fontSize: 20, fontWeight: '700', color: colors.text },
  h2: { fontSize: 18, fontWeight: '600', color: colors.text },
  content: { padding: 16, gap: 12 },
  sectionLabel: { color: colors.muted, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, fontSize: 12 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, backgroundColor: colors.card, borderRadius: 12, padding: 12, gap: 2 },
  tileLabel: { color: colors.muted, fontSize: 13 },
  tileValue: { color: colors.text, fontSize: 22, fontWeight: '600' },
  tileNote: { color: colors.muted, fontSize: 12 },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 16, gap: 8 },
  muted: { color: colors.muted },
  label: { fontSize: 15, color: colors.body },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  historyValue: { fontSize: 15, fontWeight: '600', color: colors.body, fontVariant: ['tabular-nums'] },
  historyEmergency: { color: colors.muted },
});
