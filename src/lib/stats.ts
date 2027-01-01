import type { Wake } from '../../modules/altitude-alarm';
import { pad } from './time';

const DAY_MS = 86_400_000;

/**
 * Seconds from the alarm starting to ring until you reached the floor: the time it rang, less
 * the cooldown you then stood through. Null when it was stopped some other way.
 */
export function timeToFloor(w: Wake): number | null {
  if (w.reason !== 'target') return null;
  return Math.max(0, (w.stoppedAt - w.startedAt) / 1000 - (w.cooldownSeconds ?? 0));
}

/** Wake-ups that count: debug-build stop buttons are left out, as in the streak. */
export const realWakes = (wakes: Wake[]) => wakes.filter((w) => w.reason !== 'debug');

const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export type DayResult = {
  key: string;
  /** The first alarm of the day: the wake-up. */
  first: Wake;
  /** Time to the floor for the day's first alarm; null on a day with an emergency stop. */
  seconds: number | null;
  emergency: boolean;
};

/** One entry per day on which an alarm rang, oldest first. Like the streak, an emergency stop marks the day. */
export function byDay(wakes: Wake[]): DayResult[] {
  const days = new Map<string, Wake[]>();
  for (const w of realWakes(wakes)) {
    const k = dayKey(w.startedAt);
    days.set(k, [...(days.get(k) ?? []), w]);
  }
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, ws]) => {
      const sorted = [...ws].sort((a, b) => a.startedAt - b.startedAt);
      const emergency = sorted.some((w) => w.reason === 'emergency');
      const first = sorted[0];
      return { key, first, emergency, seconds: emergency ? null : timeToFloor(first) };
    });
}

export type Summary = {
  /** Median time to the floor, in seconds; null without any. */
  median: number | null;
  fastest: number | null;
  walkedOff: number;
  emergencies: number;
  total: number;
};

/** The last `days` days of wake-ups. */
export function summarize(wakes: Wake[], now: number, days = 30): Summary {
  const recent = realWakes(wakes).filter((w) => w.startedAt >= now - days * DAY_MS);
  const times = recent
    .map(timeToFloor)
    .filter((t): t is number => t !== null)
    .sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  const median = times.length === 0 ? null : times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
  return {
    median,
    fastest: times.length ? times[0] : null,
    walkedOff: recent.filter((w) => w.reason === 'target').length,
    emergencies: recent.filter((w) => w.reason === 'emergency').length,
    total: recent.length,
  };
}

/** "45s", "1m 42s", "12m", "1h 5m". */
export function formatDuration(seconds: number) {
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 === 0 || m >= 10 ? `${m}m` : `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return m % 60 === 0 ? `${h}h` : `${h}h ${m % 60}m`;
}

/** "45 seconds", "1 minute 42 seconds": for screen readers. */
export function spokenDuration(seconds: number) {
  const s = Math.round(seconds);
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (s < 60) return unit(s, 'second');
  const m = Math.floor(s / 60);
  return s % 60 === 0 ? unit(m, 'minute') : `${unit(m, 'minute')} ${unit(s % 60, 'second')}`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sun 27 Dec". */
export function formatDay(ms: number) {
  const d = new Date(ms);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** "27 Dec 2027". */
export function formatDate(ms: number) {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
