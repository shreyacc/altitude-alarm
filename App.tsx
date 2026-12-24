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
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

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

type FloorReading = { pressure: number; altitude: number; recordedAt: number };

const SAMPLE_WINDOW = 15; // ~3 s at 5 Hz
const MIN_FLOOR_DIFF_M = 1.0;
const MAX_RECORD_GAP_MS = 15 * 60 * 1000;

function useBarometer() {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [pressure, setPressure] = useState<number | null>(null);
  const samples = useRef<number[]>([]);

  useEffect(() => {
    let sub: { remove(): void } | null = null;
    Barometer.isAvailableAsync().then((ok) => {
      setAvailable(ok);
      if (!ok) return;
      Barometer.setUpdateInterval(200);
      sub = Barometer.addListener(({ pressure: p }) => {
        samples.current.push(p);
        if (samples.current.length > SAMPLE_WINDOW) samples.current.shift();
        setPressure(p);
      });
    });
    return () => sub?.remove();
  }, []);

  /** Average of the last few seconds, so a single noisy sample doesn't skew the recording. */
  const record = useCallback((): FloorReading | null => {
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
  hour: string;
  minute: string;
  cooldown: string;
  repeatDaily: boolean;
  start: FloorReading | null;
  target: FloorReading | null;
};

const DEFAULT_FORM: Form = {
  hour: '06',
  minute: '00',
  cooldown: '8',
  repeatDaily: true,
  start: null,
  target: null,
};
const FORM_KEY = 'altitude-alarm-form-v1';

function pad(n: number) {
  return n.toString().padStart(2, '0');
}

function formatTrigger(ms: number) {
  const d = new Date(ms);
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  const day =
    d.toDateString() === today.toDateString()
      ? 'today'
      : d.toDateString() === tomorrow.toDateString()
        ? 'tomorrow'
        : d.toDateString();
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${day}`;
}

// ---------------------------------------------------------------------------

export default function App() {
  const baro = useBarometer();
  const [form, setForm] = useState<Form>(DEFAULT_FORM);
  const [alarm, setAlarm] = useState<ScheduledAlarm | null>(null);
  const [ringing, setRinging] = useState<RingingStatus | null>(null);
  const [perms, setPerms] = useState<PermissionStatus | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(FORM_KEY).then((raw) => {
      if (raw) setForm({ ...DEFAULT_FORM, ...JSON.parse(raw) });
    });
  }, []);

  const update = (patch: Partial<Form>) => {
    setForm((f) => {
      const next = { ...f, ...patch };
      AsyncStorage.setItem(FORM_KEY, JSON.stringify(next));
      return next;
    });
  };

  // Poll native state once a second while the app is open.
  useEffect(() => {
    if (!AltitudeAlarm) return;
    const refresh = () => {
      setAlarm(AltitudeAlarm!.getAlarm());
      setRinging(AltitudeAlarm!.getRingingStatus());
      setPerms(AltitudeAlarm!.getPermissionStatus());
    };
    refresh();
    const id = setInterval(refresh, 1000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);

  const recordFloor = (which: 'start' | 'target') => {
    const r = baro.record();
    if (!r) {
      Alert.alert('No reading yet', 'Wait a couple of seconds for the barometer and try again.');
      return;
    }
    update({ [which]: r });
  };

  const floorDiff =
    form.start && form.target ? form.target.altitude - form.start.altitude : null;
  const recordGapTooLong =
    form.start && form.target
      ? Math.abs(form.target.recordedAt - form.start.recordedAt) > MAX_RECORD_GAP_MS
      : false;

  const validate = (): { hour: number; minute: number; cooldown: number; diff: number } | null => {
    const hour = Number(form.hour);
    const minute = Number(form.minute);
    const cooldown = Number(form.cooldown);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) return fail('Hour must be 0–23.');
    if (!Number.isInteger(minute) || minute < 0 || minute > 59) return fail('Minute must be 0–59.');
    if (!Number.isInteger(cooldown) || cooldown < 3 || cooldown > 60)
      return fail('Cooldown must be 3–60 seconds.');
    if (floorDiff === null) return fail('Record both the start floor and the target floor.');
    if (Math.abs(floorDiff) < MIN_FLOOR_DIFF_M)
      return fail(
        `The two floors are only ${Math.abs(floorDiff).toFixed(1)} m apart. Record them again, holding the phone the same way on each floor.`,
      );
    return { hour, minute, cooldown, diff: floorDiff };
  };

  const ensureNotificationPermission = async () => {
    if (Platform.OS === 'android' && Platform.Version >= 33) {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    }
  };

  const save = async () => {
    if (!AltitudeAlarm) return;
    const v = validate();
    if (!v) return;
    await ensureNotificationPermission();
    try {
      const at = await AltitudeAlarm.scheduleAlarm(v.hour, v.minute, v.diff, v.cooldown, form.repeatDaily);
      setAlarm(AltitudeAlarm.getAlarm());
      Alert.alert('Alarm set', `Rings at ${formatTrigger(at)}.`);
    } catch (e) {
      Alert.alert('Could not set alarm', String(e));
    }
  };

  const testNow = async () => {
    if (!AltitudeAlarm) return;
    const v = validate();
    if (!v) return;
    await ensureNotificationPermission();
    await AltitudeAlarm.startTestRing(v.diff, v.cooldown);
  };

  const cancel = async () => {
    await AltitudeAlarm?.cancelAlarm();
    setAlarm(null);
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <StatusBar style="dark" />
      <Text style={styles.h1}>Altitude Alarm</Text>

      {!AltitudeAlarm && (
        <View style={[styles.card, styles.warn]}>
          <Text style={styles.warnText}>
            Sensor preview only. Scheduling and ringing need the development build (this is Expo Go
            or the web).
          </Text>
        </View>
      )}

      {ringing?.active && (
        <Pressable style={[styles.card, styles.ringing]} onPress={() => AltitudeAlarm?.openRingingScreen()}>
          <Text style={styles.ringingText}>Alarm is ringing. Tap to open the alarm screen.</Text>
        </Pressable>
      )}

      {/* Live sensor */}
      <View style={styles.card}>
        <Text style={styles.h2}>Barometer</Text>
        {baro.available === false && (
          <Text style={styles.error}>This phone has no barometer. The alarm cannot detect floors.</Text>
        )}
        {baro.pressure !== null && (
          <>
            <Text style={styles.big}>{baro.pressure.toFixed(2)} hPa</Text>
            <Text style={styles.muted}>≈ {pressureToAltitude(baro.pressure).toFixed(1)} m (estimate)</Text>
          </>
        )}
        {baro.available && baro.pressure === null && <Text style={styles.muted}>Waiting for readings…</Text>}
      </View>

      {/* Floors */}
      <View style={styles.card}>
        <Text style={styles.h2}>Floors</Text>
        <Text style={styles.muted}>
          Stand on each floor and tap Record. Record both within a few minutes of each other, since the
          weather shifts the readings over hours.
        </Text>
        <FloorRow label="Start floor (where the alarm rings)" reading={form.start} onRecord={() => recordFloor('start')} />
        <FloorRow label="Target floor (stops the alarm)" reading={form.target} onRecord={() => recordFloor('target')} />
        {floorDiff !== null && (
          <Text style={styles.diff}>
            {floorDiff < 0 ? 'Go down' : 'Go up'} {Math.abs(floorDiff).toFixed(1)} m to stop the alarm
          </Text>
        )}
        {recordGapTooLong && (
          <Text style={styles.error}>
            These were recorded more than 15 minutes apart. Re-record both for an accurate difference.
          </Text>
        )}
      </View>

      {/* Schedule */}
      <View style={styles.card}>
        <Text style={styles.h2}>Alarm</Text>
        <View style={styles.row}>
          <Text style={styles.label}>Time</Text>
          <TextInput style={styles.input} keyboardType="number-pad" maxLength={2} value={form.hour} onChangeText={(t) => update({ hour: t })} />
          <Text style={styles.big}>:</Text>
          <TextInput style={styles.input} keyboardType="number-pad" maxLength={2} value={form.minute} onChangeText={(t) => update({ minute: t })} />
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>Cooldown (seconds at target)</Text>
          <TextInput style={styles.input} keyboardType="number-pad" maxLength={2} value={form.cooldown} onChangeText={(t) => update({ cooldown: t })} />
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>Repeat every day</Text>
          <Switch value={form.repeatDaily} onValueChange={(v) => update({ repeatDaily: v })} />
        </View>

        <Button title="Set alarm" onPress={save} disabled={!AltitudeAlarm} />
        <Button title="Test: ring now" onPress={testNow} disabled={!AltitudeAlarm} secondary />

        {alarm && (
          <View style={styles.scheduled}>
            <Text style={styles.scheduledText}>
              Next: {formatTrigger(alarm.nextTriggerAt)}
              {alarm.repeatDaily ? ' (daily)' : ''} · {alarm.floorDiffMeters < 0 ? 'down' : 'up'}{' '}
              {Math.abs(alarm.floorDiffMeters).toFixed(1)} m · {alarm.cooldownSeconds}s cooldown
            </Text>
            <Button title="Cancel alarm" onPress={cancel} secondary />
          </View>
        )}
      </View>

      {/* Permissions */}
      {perms && (
        <View style={styles.card}>
          <Text style={styles.h2}>Permissions</Text>
          <PermRow ok={perms.notifications} label="Notifications" onFix={() => AltitudeAlarm?.openNotificationSettings()} />
          <PermRow ok={perms.fullScreen} label="Full-screen alarm over lock screen" onFix={() => AltitudeAlarm?.openFullScreenIntentSettings()} />
          <PermRow ok={perms.exactAlarms} label="Exact alarms" onFix={() => AltitudeAlarm?.openExactAlarmSettings()} />
        </View>
      )}
    </ScrollView>
  );
}

function fail(msg: string): null {
  Alert.alert('Check the alarm settings', msg);
  return null;
}

function FloorRow(props: { label: string; reading: FloorReading | null; onRecord: () => void }) {
  const { label, reading, onRecord } = props;
  return (
    <View style={styles.floorRow}>
      <View style={{ flex: 1 }}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.muted}>
          {reading
            ? `${reading.altitude.toFixed(1)} m · ${reading.pressure.toFixed(2)} hPa · ${new Date(reading.recordedAt).toLocaleTimeString()}`
            : 'Not recorded'}
        </Text>
      </View>
      <Button title="Record here" onPress={onRecord} small />
    </View>
  );
}

function PermRow(props: { ok: boolean; label: string; onFix: () => void }) {
  return (
    <View style={styles.floorRow}>
      <Text style={[styles.label, { flex: 1 }]}>
        {props.ok ? '✓' : '✗'} {props.label}
      </Text>
      {!props.ok && <Button title="Fix" onPress={props.onFix} small />}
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
  container: { padding: 16, paddingTop: 56, gap: 12, backgroundColor: '#F4F6F8', flexGrow: 1 },
  h1: { fontSize: 28, fontWeight: '700', color: '#111' },
  h2: { fontSize: 18, fontWeight: '600', marginBottom: 6, color: '#111' },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 16, gap: 8 },
  warn: { backgroundColor: '#FFF4E5' },
  warnText: { color: '#8A4B00' },
  ringing: { backgroundColor: '#B71C1C' },
  ringingText: { color: '#fff', fontWeight: '600' },
  big: { fontSize: 28, fontWeight: '600', color: '#111' },
  muted: { color: '#666' },
  error: { color: '#B71C1C' },
  label: { fontSize: 15, color: '#222' },
  diff: { fontSize: 16, fontWeight: '600', color: '#0B5CAD', marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'space-between' },
  floorRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  input: {
    borderWidth: 1,
    borderColor: '#CCD',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minWidth: 52,
    textAlign: 'center',
    fontSize: 18,
  },
  button: { backgroundColor: '#0B5CAD', borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  buttonSecondary: { backgroundColor: '#E8EEF5' },
  buttonSmall: { paddingVertical: 8, paddingHorizontal: 12, marginTop: 0 },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  buttonTextSecondary: { color: '#0B5CAD' },
  scheduled: { marginTop: 8, gap: 6 },
  scheduledText: { color: '#222' },
});
