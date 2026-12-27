import { ToastAndroid } from 'react-native';

import { formatIn, formatTrigger } from './time';

/** "Rings tomorrow at 6:00 AM, in 9 h 5 min", like the clock app shows after setting an alarm. */
export function announceNextRing(at: number) {
  const now = Date.now();
  ToastAndroid.show(`Rings ${formatTrigger(at, now)}, ${formatIn(at, now)}`, ToastAndroid.LONG);
}
