import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BarometerCard, Button, colors } from '@/components/ui';
import { WheelPicker } from '@/components/WheelPicker';
import { useBarometer } from '@/hooks/useBarometer';
import { useNow } from '@/hooks/useNow';
import {
  DEV_PLACEHOLDER_DIFF_M,
  MAX_READING_GAP_MS,
  MIN_ALTITUDE_DIFF_M,
  describeDiff,
  readExtra,
  writeExtra,
  type AltitudeReading,
} from '@/lib/altitude';
import { ensureNotificationPermission } from '@/lib/permissions';
import {
  ALL_DAYS,
  DAY_LETTERS,
  DAY_NAMES,
  formatDays,
  formatIn,
  formatSpan,
  formatTrigger,
  hasDay,
  pad,
  to12h,
  to24h,
  toggleDay,
} from '@/lib/time';
import { announceNextRing } from '@/lib/toast';
import { FREE_ALARM_LIMIT, usePro } from '@/pro/ProProvider';
import AltitudeAlarm, { type Alarm } from '../../modules/altitude-alarm';

type Draft = {
  hour24: number; // 0–23
  minute: number; // 0–59
  days: number; // weekday mask, 0 = once
  cooldown: number; // 1–20 s
  start: AltitudeReading | null;
  target: AltitudeReading | null;
  /** The difference saved with the alarm: used while the readings that gave it aren't both known. */
  savedDiff: number | null;
  /** Pro: a picked sound (null = the phone's alarm sound) and how long the volume takes to rise. */
  sound: string | null;
  soundName: string | null;
  rampSeconds: number;
};

const DEFAULT_DRAFT: Draft = {
  hour24: 7,
  minute: 0,
  days: ALL_DAYS,
  cooldown: 8,
  start: null,
  target: null,
  savedDiff: null,
  sound: null,
  soundName: null,
  rampSeconds: 0,
};

/** The form of the single-alarm version of the app. The first alarm made takes it over. */
const LEGACY_FORM_KEY = 'altitude-alarm-form-v2';

const HOURS_12 = Array.from({ length: 12 }, (_, i) => i + 1); // 1..12
const MINUTES = Array.from({ length: 60 }, (_, i) => i); // 0..59
const MERIDIEMS = ['AM', 'PM'] as const;
const COOLDOWNS = Array.from({ length: 20 }, (_, i) => i + 1); // 1..20
const RAMPS = [
  { seconds: 0, label: 'Off' },
  { seconds: 15, label: '15 s' },
  { seconds: 30, label: '30 s' },
  { seconds: 60, label: '1 min' },
] as const;

function draftFromAlarm(a: Alarm): Draft {
  const { start, target } = readExtra(a.extra);
  return {
    hour24: a.hour,
    minute: a.minute,
    days: a.days,
    cooldown: a.cooldownSeconds,
    start,
    target,
    savedDiff: a.floorDiffMeters,
    sound: a.sound,
    soundName: a.soundName,
    rampSeconds: a.rampSeconds,
  };
}

/**
 * A new alarm starts with the floors, cooldown and sound of the newest one: usually the same
 * stairs and the same taste in alarms.
 */
function newDraft(alarms: Alarm[]): Draft {
  const latest = alarms.reduce<Alarm | null>((l, a) => (!l || a.createdAt > l.createdAt ? a : l), null);
  if (!latest) return DEFAULT_DRAFT;
  const { start, target } = readExtra(latest.extra);
  return {
    ...DEFAULT_DRAFT,
    cooldown: latest.cooldownSeconds,
    start,
    target,
    savedDiff: latest.floorDiffMeters,
    sound: latest.sound,
    soundName: latest.soundName,
    rampSeconds: latest.rampSeconds,
  };
}

function readLegacyForm(raw: string): Partial<Draft> {
  const f = JSON.parse(raw) as Record<string, unknown>;
  const num = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined;
  const reading = (v: unknown) => readExtra(JSON.stringify({ start: v })).start;
  const out: Partial<Draft> = {
    hour24: num(f.hour24, 0, 23),
    minute: num(f.minute, 0, 59),
    cooldown: num(f.cooldown, 1, 20),
    days: typeof f.repeatDaily === 'boolean' ? (f.repeatDaily ? ALL_DAYS : 0) : undefined,
    start: reading(f.start),
    target: reading(f.target),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined && v !== null));
}

export default function AlarmScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const insets = useSafeAreaInsets();
  const pro = usePro();
  const baro = useBarometer();
  const now = useNow(5_000);

  const [existing] = useState(() => (id ? (AltitudeAlarm?.getAlarms().find((a) => a.id === id) ?? null) : null));
  const [draft, setDraft] = useState<Draft>(() =>
    existing ? draftFromAlarm(existing) : newDraft(AltitudeAlarm?.getAlarms() ?? []),
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (existing || (AltitudeAlarm?.getAlarms().length ?? 0) > 0) return;
    AsyncStorage.getItem(LEGACY_FORM_KEY)
      .then((raw) => raw && setDraft((d) => ({ ...d, ...readLegacyForm(raw) })))
      .catch(() => {});
  }, [existing]);

  // Stable, so the memoised wheels never re-render while another part of the screen updates.
  const update = useCallback(
    (patch: Partial<Draft> | ((d: Draft) => Partial<Draft>)) =>
      setDraft((d) => ({ ...d, ...(typeof patch === 'function' ? patch(d) : patch) })),
    [],
  );
  const onHour = useCallback(
    (i: number) => update((d) => ({ hour24: to24h(HOURS_12[i], to12h(d.hour24).pm) })),
    [update],
  );
  const onMinute = useCallback((i: number) => update({ minute: MINUTES[i] }), [update]);
  const onMeridiem = useCallback(
    (i: number) => update((d) => ({ hour24: to24h(to12h(d.hour24).hour12, i === 1) })),
    [update],
  );
  const onCooldown = useCallback((i: number) => update({ cooldown: COOLDOWNS[i] }), [update]);

  const recordAltitude = (which: 'start' | 'target') => {
    const r = baro.record();
    if (!r) {
      Alert.alert('No reading yet', 'Wait a couple of seconds for the barometer and try again.');
      return;
    }
    update({ [which]: r });
  };

  const measuredDiff = draft.start && draft.target ? draft.target.altitude - draft.start.altitude : null;
  const diff = measuredDiff ?? draft.savedDiff;
  const readingGap = draft.start && draft.target ? Math.abs(draft.start.recordedAt - draft.target.recordedAt) : 0;

  const validate = (): number | null => {
    if (diff === null) {
      // Dev builds only: allow testing the alarm without walking between altitudes.
      if (__DEV__) return DEV_PLACEHOLDER_DIFF_M;
      return fail('Record both the start and the target altitude.');
    }
    if (Math.abs(diff) < MIN_ALTITUDE_DIFF_M)
      return fail(
        `The two altitudes are only ${Math.abs(diff).toFixed(1)} m apart. Record them again, holding the phone the same way at each.`,
      );
    return diff;
  };

  const commit = async (floorDiffMeters: number, enabled: boolean) => {
    if (!AltitudeAlarm) return;
    setBusy(true);
    try {
      if (enabled) await ensureNotificationPermission();
      const saved = await AltitudeAlarm.saveAlarm({
        ...(existing ? { id: existing.id } : {}),
        hour: draft.hour24,
        minute: draft.minute,
        days: draft.days,
        floorDiffMeters,
        cooldownSeconds: draft.cooldown,
        enabled,
        extra: writeExtra({ start: draft.start, target: draft.target }),
        // Kept without Pro too, so it comes back with Pro; the alarm only uses it with Pro.
        sound: draft.sound,
        soundName: draft.soundName,
        rampSeconds: draft.rampSeconds,
      });
      if (saved.enabled) announceNextRing(saved.nextTriggerAt);
      router.back();
    } catch (e) {
      Alert.alert('Could not save the alarm', String(e));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!AltitudeAlarm || busy) return;
    const d = validate();
    if (d === null) return;
    const othersOn = AltitudeAlarm.getAlarms().filter((a) => a.enabled && a.id !== existing?.id).length;
    if (!pro.isPro && othersOn >= FREE_ALARM_LIMIT) {
      Alert.alert(
        'Another alarm is on',
        'Without Pro, one alarm can be on at a time. Save this one turned off, or get Pro to have them all on.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Save turned off', onPress: () => commit(d, false) },
          { text: 'Get Pro', onPress: () => router.push('/pro') },
        ],
      );
      return;
    }
    commit(d, true);
  };

  const testNow = async () => {
    if (!AltitudeAlarm) return;
    const d = validate();
    if (d === null) return;
    await ensureNotificationPermission();
    await AltitudeAlarm.startTestRing(d, draft.cooldown, draft.sound, draft.rampSeconds);
  };

  const pickSound = async (from: 'phone' | 'file') => {
    if (!AltitudeAlarm) return;
    if (!pro.isPro) {
      router.push('/pro');
      return;
    }
    try {
      const picked = from === 'phone' ? await AltitudeAlarm.pickSystemSound() : await AltitudeAlarm.pickSoundFile();
      if (picked) update({ sound: picked.sound, soundName: picked.name });
    } catch (e) {
      Alert.alert('Could not use that sound', e instanceof Error ? e.message : String(e));
    }
  };

  const setRamp = (seconds: number) => {
    if (!pro.isPro) router.push('/pro');
    else update({ rampSeconds: seconds });
  };

  const remove = () => {
    if (!existing) return;
    Alert.alert('Delete this alarm?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await AltitudeAlarm?.deleteAlarm(existing.id);
          router.back();
        },
      },
    ]);
  };

  const { hour12, pm } = to12h(draft.hour24);
  const preview = AltitudeAlarm ? AltitudeAlarm.previewTrigger(draft.hour24, draft.minute, draft.days, now) : null;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button">
          <Text style={styles.headerLink}>Cancel</Text>
        </Pressable>
        <Text style={styles.h1}>{existing ? 'Edit alarm' : 'New alarm'}</Text>
        <View style={{ minWidth: 52 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Time and days */}
        <View style={styles.card}>
          <View style={styles.wheels}>
            <WheelPicker loop values={HOURS_12} selectedIndex={hour12 - 1} onChange={onHour} />
            <Text style={styles.colon}>:</Text>
            <WheelPicker loop values={MINUTES} selectedIndex={draft.minute} format={pad} onChange={onMinute} />
            <WheelPicker values={MERIDIEMS} selectedIndex={pm ? 1 : 0} width={72} onChange={onMeridiem} />
          </View>

          <View style={styles.days}>
            {DAY_LETTERS.map((letter, i) => {
              const on = hasDay(draft.days, i);
              return (
                <Pressable
                  key={i}
                  onPress={() => update((d) => ({ days: toggleDay(d.days, i) }))}
                  accessibilityRole="checkbox"
                  accessibilityLabel={DAY_NAMES[i]}
                  accessibilityState={{ checked: on }}
                  hitSlop={4}
                  style={[styles.day, on && styles.dayOn]}>
                  <Text style={[styles.dayText, on && styles.dayTextOn]}>{letter}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.mutedCenter}>
            {draft.days === 0 ? 'Rings once. Pick days to repeat it.' : `Repeats: ${formatDays(draft.days)}`}
          </Text>
          {preview !== null && (
            <Text style={styles.preview}>
              Rings {formatTrigger(preview, now)}, {formatIn(preview, now)}
            </Text>
          )}
        </View>

        {/* Altitudes */}
        <View style={styles.card}>
          <Text style={styles.h2}>Floors</Text>
          <BarometerCard available={baro.available} pressure={baro.pressure} />
          <Text style={styles.muted}>
            Stand on each floor and tap Record, within a few minutes of each other. Air pressure changes
            with the weather, so recordings made hours apart won&apos;t match.
          </Text>
          <AltitudeRow label="Where you sleep" reading={draft.start} onRecord={() => recordAltitude('start')} />
          <AltitudeRow label="Where to walk to" reading={draft.target} onRecord={() => recordAltitude('target')} />
          {diff !== null ? (
            <Text style={styles.diff}>{describeDiff(diff)} to stop the alarm</Text>
          ) : (
            __DEV__ && (
              <Text style={styles.muted}>Dev build: without recordings, it asks you to go down 3 m.</Text>
            )
          )}
          {measuredDiff === null && draft.savedDiff !== null && (
            <Text style={styles.muted}>Record both floors again to change this.</Text>
          )}
          {readingGap > MAX_READING_GAP_MS && (
            <Text style={styles.warnText}>
              These were recorded {formatSpan(readingGap)} apart, so the weather may have changed the
              difference. Record both again, one straight after the other.
            </Text>
          )}
        </View>

        {/* Cooldown */}
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Cooldown</Text>
              <Text style={styles.muted}>Seconds to stay on the floor before it stops</Text>
            </View>
            <WheelPicker
              loop
              rows={3}
              values={COOLDOWNS}
              selectedIndex={Math.min(Math.max(draft.cooldown, 1), 20) - 1}
              onChange={onCooldown}
            />
          </View>
        </View>

        {/* Sound (Pro) */}
        <View style={styles.card}>
          <View style={styles.nameRow}>
            <Text style={styles.h2}>Sound</Text>
            {!pro.isPro && <Text style={styles.proTag}>PRO</Text>}
          </View>
          <Text style={styles.label} numberOfLines={2}>
            {pro.isPro && draft.sound ? (draft.soundName ?? 'Chosen sound') : "The phone's alarm sound"}
          </Text>
          {!pro.isPro && draft.sound && (
            <Text style={styles.muted}>Your chosen sound plays again with Pro.</Text>
          )}
          <View style={styles.row}>
            <Button title="Alarm sounds" onPress={() => pickSound('phone')} secondary small flex />
            <Button title="Audio file" onPress={() => pickSound('file')} secondary small flex />
          </View>
          {pro.isPro && draft.sound && (
            <Pressable
              onPress={() => update({ sound: null, soundName: null })}
              hitSlop={8}
              accessibilityRole="button"
              style={({ pressed }) => pressed && { opacity: 0.6 }}>
              <Text style={styles.link}>Use the phone&apos;s alarm sound</Text>
            </Pressable>
          )}

          <Text style={[styles.label, { marginTop: 8 }]}>Start quietly</Text>
          <Text style={styles.muted}>The volume rises to full over this time.</Text>
          <View style={styles.chips}>
            {RAMPS.map((r) => {
              const on = (pro.isPro ? draft.rampSeconds : 0) === r.seconds;
              return (
                <Pressable
                  key={r.seconds}
                  onPress={() => setRamp(r.seconds)}
                  accessibilityRole="radio"
                  accessibilityLabel={r.seconds === 0 ? 'Start at full volume' : `Rise to full over ${r.label}`}
                  accessibilityState={{ selected: on }}
                  style={[styles.chip, on && styles.chipOn]}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{r.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {existing && <Button title="Delete alarm" onPress={remove} danger />}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 10 }]}>
        <Button title="Test ring" onPress={testNow} disabled={!AltitudeAlarm} secondary flex />
        <Button title={busy ? 'Saving…' : 'Save'} onPress={save} disabled={!AltitudeAlarm || busy} flex />
      </View>
    </View>
  );
}

function fail(msg: string): null {
  Alert.alert('Check the alarm', msg);
  return null;
}

function AltitudeRow(props: { label: string; reading: AltitudeReading | null; onRecord: () => void }) {
  const { label, reading, onRecord } = props;
  return (
    <View style={styles.altRow}>
      <View style={{ flex: 1 }}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.muted}>
          {reading ? `${reading.altitude.toFixed(1)} m · ${reading.pressure.toFixed(2)} hPa` : 'Not recorded'}
        </Text>
      </View>
      <Button title="Record" onPress={onRecord} small />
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
  headerLink: { color: colors.primary, fontSize: 16, fontWeight: '600', minWidth: 52 },
  h1: { fontSize: 20, fontWeight: '700', color: colors.text },
  h2: { fontSize: 18, fontWeight: '600', marginBottom: 2, color: colors.text },
  content: { padding: 16, paddingBottom: 24, gap: 12 },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 16, gap: 8 },
  wheels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  colon: { fontSize: 22, fontWeight: '600', color: colors.primary },
  days: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  day: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  dayOn: { backgroundColor: colors.primary },
  dayText: { color: colors.primary, fontWeight: '700', fontSize: 15 },
  dayTextOn: { color: '#fff' },
  muted: { color: colors.muted },
  mutedCenter: { color: colors.muted, textAlign: 'center' },
  warnText: { color: colors.warnText },
  preview: { fontSize: 15, fontWeight: '600', color: colors.primary, textAlign: 'center' },
  label: { fontSize: 15, color: colors.body },
  diff: { fontSize: 16, fontWeight: '600', color: colors.primary, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  link: { color: colors.primary, fontWeight: '600', fontSize: 15 },
  chips: { flexDirection: 'row', gap: 8 },
  chip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: colors.primarySoft,
  },
  chipOn: { backgroundColor: colors.primary },
  chipText: { color: colors.primary, fontWeight: '700', fontSize: 15 },
  chipTextOn: { color: '#fff' },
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
  altRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
    backgroundColor: colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
