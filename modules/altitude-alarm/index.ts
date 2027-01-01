import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { ComponentType } from 'react';
import { View, type ViewProps } from 'react-native';

/** Weekday bits: bit 0 = Sunday … bit 6 = Saturday. 0 means the alarm rings once. */
export type DayMask = number;

export type AlarmInput = {
  /** Leave out for a new alarm. */
  id?: string;
  hour: number;
  minute: number;
  days: DayMask;
  /** Target altitude minus start altitude, in metres. Negative = go down. Never 0. */
  floorDiffMeters: number;
  cooldownSeconds: number;
  enabled: boolean;
  /** JSON the app keeps with the alarm (the recorded altitudes). Not read natively. */
  extra: string;
  /** A sound from pickSystemSound or pickSoundFile; null for the phone's alarm sound. Pro. */
  sound?: string | null;
  /** What to call that sound. */
  soundName?: string | null;
  /** Seconds for the volume to rise to full; 0 starts at full. Pro. */
  rampSeconds?: number;
};

/** The result of a sound picker: sound null means the phone's alarm sound. */
export type PickedSound = { sound: string | null; name: string | null };

export type Alarm = Required<AlarmInput> & {
  /** When it rings next (ms since epoch); 0 when it's off. */
  nextTriggerAt: number;
  createdAt: number;
};

export type RingingStatus = {
  active: boolean;
  /** The alarm that is ringing; null for a test ring. */
  alarmId: string | null;
  isTest: boolean;
  progressMeters: number;
  requiredMeters: number;
  cooldownLeftMs: number | null;
  lastStopReason: string | null;
};

/**
 * Days in a row on which every alarm that rang was stopped by walking to the floor. An emergency
 * stop breaks it unless a streak freeze (Pro) covered that day; covered days and days without an
 * alarm don't count either way.
 */
export type Streak = {
  current: number;
  best: number;
  /**
   * How today went: 'done', 'broken' (emergency stop), 'frozen' (emergency stop a streak freeze
   * covered), 'skipped' (debug stops only), or null if no alarm rang today.
   */
  today: 'done' | 'broken' | 'frozen' | 'skipped' | null;
  /** Days on which an alarm rang. 0 means there is no history yet. */
  daysWithAlarms: number;
  /** Streak freezes left this calendar month. They only work with Pro. */
  freezesLeft: number;
  freezesPerMonth: number;
};

export type StopReason = 'target' | 'emergency' | 'debug';

export type Wake = {
  /** Null if the alarm rang before alarms had ids. */
  alarmId: string | null;
  startedAt: number;
  stoppedAt: number;
  reason: StopReason;
  /** The alarm's cooldown when it rang; null in entries logged before this was recorded. */
  cooldownSeconds: number | null;
};

export type QuotePack = {
  id: string;
  name: string;
  description: string;
  /** Only with Pro. */
  pro: boolean;
  quotes: string[];
};

/** A look for the ringing screen. Colours are #RRGGBB. */
export type RingingTheme = {
  id: string;
  name: string;
  /** Only with Pro. */
  pro: boolean;
  /** Background, top to bottom. */
  top: string;
  bottom: string;
  text: string;
  detail: string;
  /** Progress bar and the "Stay here" countdown. */
  accent: string;
  button: string;
  buttonText: string;
};

export type PermissionStatus = {
  notifications: boolean;
  exactAlarms: boolean;
  fullScreen: boolean;
};

type AltitudeAlarmNative = {
  hasBarometer(): boolean;
  /** Every alarm, oldest first. */
  getAlarms(): Alarm[];
  /**
   * Adds an alarm (no id) or replaces the one with that id and registers its next ring. Rejects
   * when exact alarms aren't allowed. Resolves with the alarm as saved.
   */
  saveAlarm(alarm: AlarmInput): Promise<Alarm>;
  /** Resolves with the alarm, or null if it no longer exists. */
  setAlarmEnabled(id: string, enabled: boolean): Promise<Alarm | null>;
  deleteAlarm(id: string): Promise<void>;
  /** When an alarm saved at `nowMs` would first ring (ms). Same rule as saveAlarm. */
  previewTrigger(hour: number, minute: number, days: DayMask, nowMs: number): number;
  getStreak(): Streak;
  /** Tells native code whether the user has Pro, for streak freezes and Pro quote packs. */
  setProActive(active: boolean): void;
  /** Every real alarm that rang (test rings aren't logged), oldest first. */
  getWakeLog(): Wake[];
  /** Every quote pack in the app, free and Pro. */
  getQuotePacks(): QuotePack[];
  /** The packs quotes are drawn from when an alarm is walked off. Empty means quotes are off. */
  getEnabledQuotePacks(): string[];
  setEnabledQuotePacks(ids: string[]): void;
  getRingingThemes(): RingingTheme[];
  /** The chosen theme's id. While Pro is off, a Pro theme is kept but the default is shown. */
  getRingingTheme(): string;
  setRingingTheme(id: string): void;
  /** Opens the ringing screen in that theme with sample progress. Nothing rings. */
  previewRingingTheme(id: string): void;
  /** The sound and ramp only apply with Pro. */
  startTestRing(
    floorDiffMeters: number,
    cooldownSeconds: number,
    sound: string | null,
    rampSeconds: number,
  ): Promise<void>;
  /**
   * Android's alarm sound picker. Resolves with the choice (copied into the app), or null if the
   * user backed out. Rejects if the sound can't be used.
   */
  pickSystemSound(): Promise<PickedSound | null>;
  /** Any audio file, through Android's file picker. Like pickSystemSound. */
  pickSoundFile(): Promise<PickedSound | null>;
  getRingingStatus(): RingingStatus;
  openRingingScreen(): void;
  /** Debug builds only. */
  debugStopRinging(): void;
  getPermissionStatus(): PermissionStatus;
  openFullScreenIntentSettings(): void;
  openExactAlarmSettings(): void;
  openNotificationSettings(): void;
};

/**
 * Null when running in Expo Go or on the web: the alarm needs a development build
 * (the native code in ./android is compiled into the app).
 */
const AltitudeAlarm = requireOptionalNativeModule<AltitudeAlarmNative>('AltitudeAlarm');

export default AltitudeAlarm;

export type WheelSoundProps = ViewProps & {
  /** Row height in physical pixels, exactly as laid out. */
  rowHeightPx: number;
  /** Values per lap for looping wheels, 0 otherwise. */
  lapRows: number;
};

/**
 * Wrap a wheel's ScrollView (as the only child) to play a native tick sound per row (Samsung's own
 * picker tick on Samsung phones). Falls back to a plain View (no ticks) without the development build.
 */
export const WheelSound: ComponentType<WheelSoundProps> = AltitudeAlarm
  ? requireNativeView<WheelSoundProps>('AltitudeAlarm')
  : View;
