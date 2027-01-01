import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  AppState,
  Pressable,
  StatusBar as RNStatusBar,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import { StreakCard } from '@/components/StreakCard';
import { BarometerCard, Button, colors } from '@/components/ui';
import { useBarometer } from '@/hooks/useBarometer';
import { useNow } from '@/hooks/useNow';
import { describeDiff } from '@/lib/altitude';
import { ensureNotificationPermission } from '@/lib/permissions';
import { formatClock, formatDays, formatIn, formatTrigger } from '@/lib/time';
import { announceNextRing } from '@/lib/toast';
import { FREE_ALARM_LIMIT, usePro } from '@/pro/ProProvider';
import { useFreeLimits } from '@/pro/useFreeLimits';
import AltitudeAlarm, {
  type Alarm,
  type PermissionStatus,
  type RingingStatus,
  type Streak,
} from '../../modules/altitude-alarm';

export default function HomeScreen() {
  const baro = useBarometer();
  const pro = usePro();
  const now = useNow(5_000);
  const [alarms, setAlarms] = useState<Alarm[]>(() => AltitudeAlarm?.getAlarms() ?? []);
  const [ringing, setRinging] = useState<RingingStatus | null>(null);
  const [perms, setPerms] = useState<PermissionStatus | null>(null);
  const [streak, setStreak] = useState<Streak | null>(() => AltitudeAlarm?.getStreak() ?? null);

  const refresh = useCallback(() => {
    if (!AltitudeAlarm) return;
    setAlarms(keepIfSame<Alarm[]>(AltitudeAlarm.getAlarms()));
    setStreak(keepIfSame<Streak | null>(AltitudeAlarm.getStreak()));
    setRinging(keepIfSame<RingingStatus | null>(AltitudeAlarm.getRingingStatus()));
    setPerms(keepIfSame<PermissionStatus | null>(AltitudeAlarm.getPermissionStatus()));
  }, []);

  // Poll native state once a second while the app is open (re-rendering only when it changed):
  // an alarm that rang has moved on to its next time, or turned off.
  useEffect(() => {
    const id = setInterval(refresh, 1000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [refresh]);
  // Straight away when coming back from the alarm editor.
  useFocusEffect(refresh);

  useFreeLimits(alarms, refresh);

  const addAlarm = () => {
    if (!pro.isPro && alarms.length >= FREE_ALARM_LIMIT) router.push('/pro');
    else router.push('/alarm');
  };

  const setEnabled = async (a: Alarm, on: boolean) => {
    if (!AltitudeAlarm) return;
    if (on && !pro.isPro && alarms.filter((x) => x.enabled && x.id !== a.id).length >= FREE_ALARM_LIMIT) {
      Alert.alert('Another alarm is on', 'Without Pro, one alarm can be on at a time.', [
        { text: 'OK', style: 'cancel' },
        { text: 'Get Pro', onPress: () => router.push('/pro') },
      ]);
      return;
    }
    try {
      if (on) await ensureNotificationPermission();
      const saved = await AltitudeAlarm.setAlarmEnabled(a.id, on);
      if (saved?.enabled) announceNextRing(saved.nextTriggerAt);
    } catch (e) {
      Alert.alert('Could not change the alarm', String(e));
    }
    refresh();
  };

  const next = alarms
    .filter((a) => a.enabled && a.nextTriggerAt > 0)
    .reduce<Alarm | null>((n, a) => (!n || a.nextTriggerAt < n.nextTriggerAt ? a : n), null);
  const missingPerms = perms && (!perms.notifications || !perms.fullScreen || !perms.exactAlarms);
  const overFreeLimit = pro.knowsEntitlement && !pro.isPro && alarms.length > FREE_ALARM_LIMIT;

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />

      {/* Pinned header: title + live barometer stay visible while scrolling. */}
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text style={styles.h1}>Altitude Alarm</Text>
          {/* Not <Link asChild>: it drops a Pressable's function style, and with it the pill. */}
          <Pressable
            onPress={() => router.push('/pro')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={pro.isPro ? 'Altitude Alarm Pro' : 'Get Pro'}
            style={({ pressed }) => [styles.proPill, pro.isPro && styles.proPillActive, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.proPillText, pro.isPro && styles.proPillTextActive]}>
              {pro.isPro ? 'PRO' : 'Get Pro'}
            </Text>
          </Pressable>
        </View>
        <BarometerCard available={baro.available} pressure={baro.pressure} />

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

        {streak && streak.daysWithAlarms > 0 && (
          <StreakCard
            streak={streak}
            isPro={pro.isPro}
            onPress={() => router.push(pro.isPro ? '/stats' : '/pro')}
          />
        )}

        {alarms.length > 0 && (
          <Text style={styles.next}>
            {next
              ? `Next alarm ${formatTrigger(next.nextTriggerAt, now)}, ${formatIn(next.nextTriggerAt, now)}`
              : 'No alarm is on'}
          </Text>
        )}

        {alarms.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.h2}>No alarms yet</Text>
            <Text style={styles.muted}>
              Set a time, then record two floors: where you sleep and where you have to walk to. The
              alarm keeps ringing until you get there and stay for a few seconds.
            </Text>
          </View>
        ) : (
          alarms.map((a) => (
            <AlarmRow
              key={a.id}
              alarm={a}
              ringing={ringing?.active === true && ringing.alarmId === a.id}
              onPress={() => router.push({ pathname: '/alarm', params: { id: a.id } })}
              onToggle={(on) => setEnabled(a, on)}
            />
          ))
        )}

        {overFreeLimit && (
          <View style={styles.warn}>
            <Text style={styles.warnText}>
              Without Pro, one alarm can be on at a time. Your other alarms are kept, turned off.
            </Text>
          </View>
        )}

        <Button
          title={!pro.isPro && alarms.length >= FREE_ALARM_LIMIT ? 'Add alarm · Pro' : 'Add alarm'}
          onPress={addAlarm}
          disabled={!AltitudeAlarm}
        />

        {AltitudeAlarm && (
          <View style={[styles.card, styles.links]}>
            <LinkRow
              title="Morning quotes"
              detail="Shown when you reach your floor"
              onPress={() => router.push('/quotes')}
            />
            <View style={styles.separator} />
            <LinkRow title="Alarm screen" detail="How it looks while ringing" onPress={() => router.push('/themes')} />
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function AlarmRow(props: { alarm: Alarm; ringing: boolean; onPress: () => void; onToggle: (on: boolean) => void }) {
  const { alarm: a } = props;
  return (
    <Pressable
      onPress={props.onPress}
      style={({ pressed }) => [styles.card, styles.alarmRow, pressed && { opacity: 0.7 }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.alarmTime, !a.enabled && styles.off]}>{formatClock(a.hour, a.minute)}</Text>
        <Text style={styles.muted}>
          {formatDays(a.days)} · {describeDiff(a.floorDiffMeters)} · {a.cooldownSeconds} s
        </Text>
        {props.ringing && <Text style={styles.ringingTag}>Ringing now</Text>}
      </View>
      <Switch
        value={a.enabled}
        onValueChange={props.onToggle}
        accessibilityLabel={`Alarm at ${formatClock(a.hour, a.minute)}`}
      />
    </Pressable>
  );
}

/** State updater that keeps the previous value when the new one is equal, so React skips the render. */
function keepIfSame<T>(next: T) {
  return (prev: T) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
}

function LinkRow(props: { title: string; detail: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.linkRow, pressed && { opacity: 0.6 }]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.label}>{props.title}</Text>
        <Text style={styles.muted}>{props.detail}</Text>
      </View>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

function PermRow(props: { label: string; onFix: () => void }) {
  return (
    <View style={styles.permRow}>
      <Text style={[styles.label, { flex: 1 }]}>✗ {props.label}</Text>
      <Button title="Fix" onPress={props.onFix} small />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, paddingTop: RNStatusBar.currentHeight ?? 0 },
  header: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    gap: 8,
    backgroundColor: colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  content: { padding: 16, paddingBottom: 72, gap: 12 },
  h1: { fontSize: 24, fontWeight: '700', color: colors.text },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  proPill: { backgroundColor: colors.primarySoft, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  proPillActive: { backgroundColor: colors.primary },
  proPillText: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  proPillTextActive: { color: '#fff', letterSpacing: 1 },
  h2: { fontSize: 18, fontWeight: '600', marginBottom: 2, color: colors.text },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 16, gap: 8 },
  warn: { backgroundColor: colors.warnBg, borderRadius: 10, padding: 12 },
  warnText: { color: colors.warnText },
  ringing: { backgroundColor: colors.danger, borderRadius: 10, padding: 12, gap: 8 },
  ringingText: { color: '#fff', fontWeight: '600' },
  ringingTag: { color: colors.danger, fontWeight: '700' },
  muted: { color: colors.muted },
  label: { fontSize: 15, color: colors.body },
  next: { fontSize: 15, fontWeight: '600', color: colors.primary, textAlign: 'center' },
  alarmRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  alarmTime: { fontSize: 30, fontWeight: '600', color: colors.text },
  off: { color: '#9AA3AD' },
  permRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  links: { marginTop: 8, paddingVertical: 4, gap: 0 },
  linkRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  chevron: { fontSize: 26, color: colors.primary, fontWeight: '600' },
});
