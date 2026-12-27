export const pad = (n: number) => n.toString().padStart(2, '0');

export const to12h = (hour24: number) => ({ hour12: hour24 % 12 === 0 ? 12 : hour24 % 12, pm: hour24 >= 12 });
export const to24h = (hour12: number, pm: boolean) => (hour12 % 12) + (pm ? 12 : 0);

export function formatClock(hour24: number, minute: number) {
  const { hour12, pm } = to12h(hour24);
  return `${hour12}:${pad(minute)} ${pm ? 'PM' : 'AM'}`;
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "today at 8:00 PM", "tomorrow at 6:00 AM", "Saturday at 6:00 AM", or "Sat Jan 09 2027 at 6:00 AM". */
export function formatTrigger(ms: number, now: number) {
  const d = new Date(ms);
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - startOfToday.getTime()) / 86_400_000);
  const day =
    days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 1 && days < 7 ? WEEKDAY_NAMES[d.getDay()] : d.toDateString();
  return `${day} at ${formatClock(d.getHours(), d.getMinutes())}`;
}

/** "in 2 h 5 min", "in 45 min", "in under a minute" (counting to the minute it rings, like a clock). */
export function formatIn(ms: number, now: number) {
  const diff = ms - now;
  if (diff < 60_000) return 'in under a minute';
  const mins = Math.ceil(diff / 60_000);
  if (mins >= 48 * 60) {
    // Days only from two days on: "in 24 h" reads better than "in 1 d".
    const d = Math.floor(mins / 1440);
    const dh = Math.floor((mins % 1440) / 60);
    return dh === 0 ? `in ${d} d` : `in ${d} d ${dh} h`;
  }
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `in ${m} min`;
  return m === 0 ? `in ${h} h` : `in ${h} h ${m} min`;
}

/** "5 min", "3 h", "2 days": how far apart two times are. */
export function formatSpan(ms: number) {
  const mins = Math.round(Math.abs(ms) / 60_000);
  if (mins < 60) return `${mins} min`;
  const h = Math.round(mins / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} days`;
}

// ---- Days of the week, as the native day mask: bit 0 = Sunday … bit 6 = Saturday ----

export const ALL_DAYS = 0x7f;
export const WEEKDAYS = 0b0111110;
export const WEEKENDS = 0b1000001;
/** Sunday first, matching the bit order. */
export const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
export const DAY_NAMES = WEEKDAY_NAMES;

export const hasDay = (days: number, i: number) => (days & (1 << i)) !== 0;
export const toggleDay = (days: number, i: number) => days ^ (1 << i);

/** "Once", "Every day", "Weekdays", "Weekends" or "Mon, Wed, Fri". */
export function formatDays(days: number) {
  if (days === 0) return 'Once';
  if (days === ALL_DAYS) return 'Every day';
  if (days === WEEKDAYS) return 'Weekdays';
  if (days === WEEKENDS) return 'Weekends';
  return WEEKDAY_SHORT.filter((_, i) => hasDay(days, i)).join(', ');
}
