import { requireOptionalNativeModule } from 'expo';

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
  getAlarm(): ScheduledAlarm | null;
  startTestRing(floorDiffMeters: number, cooldownSeconds: number): Promise<void>;
  getRingingStatus(): RingingStatus;
  openRingingScreen(): void;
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
