import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { Barometer } from 'expo-sensors';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  PermissionsAndroid,
  Platform,
  Pressable,
  StatusBar as RNStatusBar,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import { WheelPicker } from './components/WheelPicker';
import AltitudeAlarm, {
  type PermissionStatus,
  type RingingStatus,
  type ScheduledAlarm,
} from './modules/altitude-alarm';

// ---------------------------------------------------------------------------
// Barometer helpers

/** Same formula as Android's SensorManager.getAltitude (standard atmosphere). */
function pressureToAltitude(hPa: number): number {
  return 44330 * (1 - Math.pow(hPa / 1013.25, 1 / 5.255));
}

type AltitudeReading = { pressure: number; altitude: number; recordedAt: number };

const SAMPLE_WINDOW = 15; // ~3 s at 5 Hz
const DISPLAY_EVERY_N_SAMPLES = 5; // refresh the on-screen reading about once a second
const MIN_ALTITUDE_DIFF_M = 1.0;
const DEV_PLACEHOLDER_DIFF_M = -3;

function useBarometer() {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [pressure, setPressure] = useState<number | null>(null);
  const samples = useRef<number[]>([]);

  useEffect(() => {
    let sub: { remove(): void } | null = null;
    let count = 0;
    Barometer.isAvailableAsync().then((ok) => {
      setAvailable(ok);
      if (!ok) return;
      Barometer.setUpdateInterval(200);
      sub = Barometer.addListener(({ pressure: p }) => {
        samples.current.push(p);
        if (samples.current.length > SAMPLE_WINDOW) samples.current.shift();
        if (count++ % DISPLAY_EVERY_N_SAMPLES === 0) setPressure(p);
      });
    });
    return () => sub?.remove();
  }, []);

  /** Average of the last few seconds, so a single noisy sample doesn't skew the recording. */
  const record = useCallback((): AltitudeReading | null => {
    const s = samples.current;
    if (s.length < 5) return null;
    const avg = s.reduce((a, b) => a + b, 0) / s.length;
    return { pressure: avg, altitude: pressureToAltitude(avg), recordedAt: Date.now() };
  }, []);

  return { available, pressure, record };
}

// ---------------------------------------------------------------------------
// Persisted form

type Form = {
  hour24: number; // 0–23
  minute: number; // 0–59
  cooldown: number; // 1–20 s
  repeatDaily: boolean;
  start: AltitudeReading | null;
  target: AltitudeReading | null;
};

const DEFAULT_FORM: Form = {
  hour24: 6,
  minute: 0,
  cooldown: 8,
  repeatDaily: true,
  start: null,
  target: null,
};
const FORM_KEY = 'altitude-alarm-form-v2';

const HOURS_12 = Array.from({ length: 12 }, (_, i) => i + 1); // 1..12
const MINUTES = Array.from({ length: 60 }, (_, i) => i); // 0..59
const MERIDIEMS = ['AM', 'PM'] as const;
const COOLDOWNS = Array.from({ length: 20 }, (_, i) => i + 1); // 1..20

const pad = (n: number) => n.toString().padStart(2, '0');
const to12h = (hour24: number) => ({ hour12: hour24 % 12 === 0 ? 12 : hour24 % 12, pm: hour24 >= 12 });
const to24h = (hour12: number, pm: boolean) => (hour12 % 12) + (pm ? 12 : 0);

function formatClock(hour24: number, minute: number) {
  const { hour12, pm } = to12h(hour24);
  return `${hour12}:${pad(minute)} ${pm ? 'PM' : 'AM'}`;
}

/** "today at 8:00 PM", "tomorrow at 6:00 AM", or "Sat Dec 26 2026 at 6:00 AM". */
function formatTrigger(ms: number, now: number) {
  const d = new Date(ms);
  const today = new Date(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(today.getDate() + 1);
  const day =
    d.toDateString() === today.toDateString()
      ? 'today'
      : d.toDateString() === tomorrow.toDateString()
        ? 'tomorrow'
        : d.toDateString();
  return `${day} at ${formatClock(d.getHours(), d.getMinutes())}`;
}

/** "in 2 h 5 min", "in 45 min", "in under a minute" (counting to the minute it rings, like a clock). */
function formatIn(ms: number, now: number) {
  const diff = ms - now;
  if (diff < 60_000) return 'in under a minute';
  const mins = Math.ceil(diff / 60_000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `in ${m} min`;
  return m === 0 ? `in ${h} h` : `in ${h} h ${m} min`;
}

/** The current time, refreshed every few seconds (for "in 2 h 5 min"). */
function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

// ---------------------------------------------------------------------------

export default function App() {
  const baro = useBarometer();
  const [form, setForm] = useState<Form>(DEFAULT_FORM);
  const [alarm, setAlarm] = useState<ScheduledAlarm | null>(null);
  const [ringing, setRinging] = useState<RingingStatus | null>(null);
  const [perms, setPerms] = useState<PermissionStatus | null>(null);
  const now = useNow(5_000);

  useEffect(() => {
    AsyncStorage.getItem(FORM_KEY).then((raw) => {
      if (raw) setForm({ ...DEFAULT_FORM, ...JSON.parse(raw) });
    });
  }, []);

  // Stable, so the memoised wheels never re-render while another part of the screen updates.
  const update = useCallback((patch: Partial<Form> | ((f: Form) => Partial<Form>)) => {
    setForm((f) => {
      const next = { ...f, ...(typeof patch === 'function' ? patch(f) : patch) };
      AsyncStorage.setItem(FORM_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const onHour = useCallback(
    (i: number) => update((f) => ({ hour24: to24h(HOURS_12[i], to12h(f.hour24).pm) })),
    [update],
  );
  const onMinute = useCallback((i: number) => update({ minute: MINUTES[i] }), [update]);
  const onMeridiem = useCallback(
    (i: number) => update((f) => ({ hour24: to24h(to12h(f.hour24).hour12, i === 1) })),
    [update],
  );
  const onCooldown = useCallback((i: number) => update({ cooldown: COOLDOWNS[i] }), [update]);

  // Poll native state once a second while the app is open (re-rendering only when it changed).
  useEffect(() => {
    if (!AltitudeAlarm) return;
    const refresh = () => {
      setAlarm(keepIfSame(AltitudeAlarm!.getAlarm()));
      setRinging(keepIfSame(AltitudeAlarm!.getRingingStatus()));
      setPerms(keepIfSame(AltitudeAlarm!.getPermissionStatus()));
    };
    refresh();
    const id = setInterval(refresh, 1000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);

  const recordAltitude = (which: 'start' | 'target') => {
    const r = baro.record();
    if (!r) {
      Alert.alert('No reading yet', 'Wait a couple of seconds for the barometer and try again.');
      return;
    }
    update({ [which]: r });
  };

  const altitudeDiff =
    form.start && form.target ? form.target.altitude - form.start.altitude : null;

  const validate = (): number | null => {
    if (altitudeDiff === null) {
      // Dev builds only: allow testing the alarm without walking between altitudes.
      if (__DEV__) return DEV_PLACEHOLDER_DIFF_M;
      return fail('Record both the start and the target altitude.');
    }
    if (Math.abs(altitudeDiff) < MIN_ALTITUDE_DIFF_M)
      return fail(
        `The two altitudes are only ${Math.abs(altitudeDiff).toFixed(1)} m apart. Record them again, holding the phone the same way at each.`,
      );
    return altitudeDiff;
  };

  const ensureNotificationPermission = async () => {
    if (Platform.OS === 'android' && Platform.Version >= 33) {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    }
  };

  const save = async () => {
    if (!AltitudeAlarm) return;
    const diff = validate();
    if (diff === null) return;
    await ensureNotificationPermission();
    try {
      const at = await AltitudeAlarm.scheduleAlarm(form.hour24, form.minute, diff, form.cooldown, form.repeatDaily);
      setAlarm(AltitudeAlarm.getAlarm());
      const t = Date.now();
      Alert.alert('Alarm set', `Rings ${formatTrigger(at, t)}, ${formatIn(at, t)}.`);
    } catch (e) {
      Alert.alert('Could not set alarm', String(e));
    }
  };

  const testNow = async () => {
    if (!AltitudeAlarm) return;
    const diff = validate();
    if (diff === null) return;
    await ensureNotificationPermission();
    await AltitudeAlarm.startTestRing(diff, form.cooldown);
  };

  const cancel = async () => {
    await AltitudeAlarm?.cancelAlarm();
    setAlarm(null);
  };

  const { hour12, pm } = to12h(form.hour24);
  const missingPerms = perms && (!perms.notifications || !perms.fullScreen || !perms.exactAlarms);
  // When the time on the wheels would ring if set now (hidden when that's the alarm already set).
  const preview = AltitudeAlarm ? AltitudeAlarm.previewTrigger(form.hour24, form.minute, now) : null;
  const previewIsSet = alarm !== null && alarm.hour === form.hour24 && alarm.minute === form.minute;

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />

      {/* Pinned header: title + live barometer stay visible while scrolling. */}
      <View style={styles.header}>
        <Text style={styles.h1}>Altitude Alarm</Text>
        <View style={styles.baroCard}>
          <Text style={styles.baroLabel}>Barometer</Text>
          {baro.available === false ? (
            <Text style={styles.error}>Not available on this phone</Text>
          ) : baro.pressure === null ? (
            <Text style={styles.muted}>Waiting…</Text>
          ) : (
            <Text style={styles.baroValue}>
              {baro.pressure.toFixed(2)} hPa
              <Text style={styles.muted}>  ·  ≈ {pressureToAltitude(baro.pressure).toFixed(1)} m</Text>
            </Text>
          )}
        </View>

        {ringing?.active && (
          <Pressable style={styles.ringing} onPress={() => AltitudeAlarm?.openRingingScreen()}>
            <Text style={styles.ringingText}>Alarm is ringing. Tap to open the alarm screen.</Text>
            {__DEV__ && (
              <Button title="Stop now (debug)" onPress={() => AltitudeAlarm?.debugStopRinging()} secondary small />
            )}
          </Pressable>
        )}

        {!AltitudeAlarm && (
          <View style={styles.warn}>
            <Text style={styles.warnText}>
              Sensor preview only. Scheduling and ringing need the development build.
            </Text>
          </View>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Only shown when something the alarm needs is missing. */}
        {missingPerms && (
          <View style={[styles.card, styles.warn]}>
            <Text style={styles.h2}>Needed for the alarm to work</Text>
            {!perms.notifications && (
              <PermRow label="Notifications" onFix={() => AltitudeAlarm?.openNotificationSettings()} />
            )}
            {!perms.fullScreen && (
              <PermRow label="Full-screen alarm over lock screen" onFix={() => AltitudeAlarm?.openFullScreenIntentSettings()} />
            )}
            {!perms.exactAlarms && (
              <PermRow label="Exact alarms" onFix={() => AltitudeAlarm?.openExactAlarmSettings()} />
            )}
          </View>
        )}

        {/* Altitudes */}
        <View style={styles.card}>
          <Text style={styles.h2}>Altitudes</Text>
          <Text style={styles.muted}>
            Stand at each altitude and tap Record, within a few minutes of each other. Air pressure
            changes with the weather through the day, so recordings made hours apart won&apos;t match.
          </Text>
          <AltitudeRow label="Start altitude" reading={form.start} onRecord={() => recordAltitude('start')} />
          <AltitudeRow label="Target altitude" reading={form.target} onRecord={() => recordAltitude('target')} />
          {altitudeDiff !== null && (
            <Text style={styles.diff}>
              {altitudeDiff < 0 ? 'Go down' : 'Go up'} {Math.abs(altitudeDiff).toFixed(1)} m to stop the alarm
            </Text>
          )}
        </View>

        {/* Alarm */}
        <View style={styles.card}>
          <Text style={styles.h2}>Alarm</Text>

          <Text style={styles.label}>Time</Text>
          <View style={styles.wheels}>
            <WheelPicker
              loop
              values={HOURS_12}
              selectedIndex={hour12 - 1}
              onChange={onHour}
            />
            <Text style={styles.colon}>:</Text>
            <WheelPicker
              loop
              values={MINUTES}
              selectedIndex={form.minute}
              format={pad}
              onChange={onMinute}
            />
            <WheelPicker
              values={MERIDIEMS}
              selectedIndex={pm ? 1 : 0}
              width={72}
              onChange={onMeridiem}
            />
          </View>

          <View style={styles.row}>
            <Text style={[styles.label, { flex: 1 }]}>Cooldown (seconds at target)</Text>
            <WheelPicker
              loop
              rows={3}
              values={COOLDOWNS}
              selectedIndex={Math.min(Math.max(form.cooldown, 1), 20) - 1}
              onChange={onCooldown}
            />
          </View>

          <View style={styles.row}>
            <Text style={[styles.label, { flex: 1 }]}>Repeat every day</Text>
            <Switch value={form.repeatDaily} onValueChange={(v) => update({ repeatDaily: v })} />
          </View>

          {preview !== null && !previewIsSet && (
            <Text style={styles.preview}>
              Rings {formatTrigger(preview, now)}, {formatIn(preview, now)}
            </Text>
          )}
          <Button title="Set alarm" onPress={save} disabled={!AltitudeAlarm} />
          <Button title="Test: ring now" onPress={testNow} disabled={!AltitudeAlarm} secondary />

          {alarm && (
            <View style={styles.scheduled}>
              <Text style={styles.scheduledText}>
                Next: {formatTrigger(alarm.nextTriggerAt, now)}, {formatIn(alarm.nextTriggerAt, now)}
                {alarm.repeatDaily ? ' (daily)' : ''} · {alarm.floorDiffMeters < 0 ? 'down' : 'up'}{' '}
                {Math.abs(alarm.floorDiffMeters).toFixed(1)} m · {alarm.cooldownSeconds}s cooldown
              </Text>
              <Button title="Cancel alarm" onPress={cancel} secondary />
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

/** State updater that keeps the previous value when the new one is equal, so React skips the render. */
function keepIfSame<T>(next: T | null) {
  return (prev: T | null) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
}

function fail(msg: string): null {
  Alert.alert('Check the alarm settings', msg);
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

function PermRow(props: { label: string; onFix: () => void }) {
  return (
    <View style={styles.altRow}>
      <Text style={[styles.label, { flex: 1 }]}>✗ {props.label}</Text>
      <Button title="Fix" onPress={props.onFix} small />
    </View>
  );
}

function Button(props: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  small?: boolean;
}) {
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      style={({ pressed }) => [
        styles.button,
        props.secondary && styles.buttonSecondary,
        props.small && styles.buttonSmall,
        (pressed || props.disabled) && { opacity: 0.5 },
      ]}>
      <Text style={[styles.buttonText, props.secondary && styles.buttonTextSecondary]}>{props.title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F4F6F8', paddingTop: RNStatusBar.currentHeight ?? 0 },
  header: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    gap: 8,
    backgroundColor: '#F4F6F8',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#D5DAE0',
  },
  content: { padding: 16, paddingBottom: 72, gap: 12 },
  h1: { fontSize: 24, fontWeight: '700', color: '#111' },
  h2: { fontSize: 18, fontWeight: '600', marginBottom: 2, color: '#111' },
  baroCard: {
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  baroLabel: { fontSize: 14, fontWeight: '600', color: '#444' },
  baroValue: { fontSize: 17, fontWeight: '600', color: '#111' },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 16, gap: 8 },
  warn: { backgroundColor: '#FFF4E5', borderRadius: 10, padding: 12 },
  warnText: { color: '#8A4B00' },
  ringing: { backgroundColor: '#B71C1C', borderRadius: 10, padding: 12, gap: 8 },
  ringingText: { color: '#fff', fontWeight: '600' },
  muted: { color: '#666' },
  error: { color: '#B71C1C' },
  label: { fontSize: 15, color: '#222' },
  diff: { fontSize: 16, fontWeight: '600', color: '#0B5CAD', marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  altRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  wheels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  colon: { fontSize: 22, fontWeight: '600', color: '#0B5CAD' },
  button: { backgroundColor: '#0B5CAD', borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  buttonSecondary: { backgroundColor: '#E8EEF5' },
  buttonSmall: { paddingVertical: 8, paddingHorizontal: 14, marginTop: 0 },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  buttonTextSecondary: { color: '#0B5CAD' },
  preview: { fontSize: 15, fontWeight: '600', color: '#0B5CAD', textAlign: 'center', marginTop: 4 },
  scheduled: { marginTop: 8, gap: 6 },
  scheduledText: { color: '#222' },
});
