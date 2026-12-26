import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { ComponentType } from 'react';
import { View, type ViewProps } from 'react-native';

export type ScheduledAlarm = {
  hour: number;
  minute: number;
  /** Target altitude minus start altitude, in metres. Negative = go down. */
  floorDiffMeters: number;
  cooldownSeconds: number;
  repeatDaily: boolean;
  nextTriggerAt: number;
};

export type RingingStatus = {
  active: boolean;
  progressMeters: number;
  requiredMeters: number;
  cooldownLeftMs: number | null;
  lastStopReason: string | null;
};

export type PermissionStatus = {
  notifications: boolean;
  exactAlarms: boolean;
  fullScreen: boolean;
};

type AltitudeAlarmNative = {
  hasBarometer(): boolean;
  scheduleAlarm(
    hour: number,
    minute: number,
    floorDiffMeters: number,
    cooldownSeconds: number,
    repeatDaily: boolean,
  ): Promise<number>;
  cancelAlarm(): Promise<void>;
  /** When an alarm set at `nowMs` for hour:minute would first ring (ms). Same rule as scheduleAlarm. */
  previewTrigger(hour: number, minute: number, nowMs: number): number;
  getAlarm(): ScheduledAlarm | null;
  startTestRing(floorDiffMeters: number, cooldownSeconds: number): Promise<void>;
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
