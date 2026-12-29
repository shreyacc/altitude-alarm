import { useEffect } from 'react';

import AltitudeAlarm, { type Alarm } from '../../modules/altitude-alarm';
import { FREE_ALARM_LIMIT, usePro } from './ProProvider';

/** The quote pack everyone has. */
export const FREE_QUOTE_PACK = 'good-morning';

/**
 * When Pro has ended (or was refunded), take back what needs it, keeping the user's things:
 * only the oldest alarm that is on stays on, and Pro quote packs are switched off. Nothing
 * happens until Google Play's answer is known.
 */
export function useFreeLimits(alarms: Alarm[], onChanged: () => void) {
  const { isPro, knowsEntitlement } = usePro();
  const limited = !!AltitudeAlarm && knowsEntitlement && !isPro;

  useEffect(() => {
    if (!limited) return;
    const over = alarms.filter((a) => a.enabled).slice(FREE_ALARM_LIMIT);
    if (over.length === 0) return;
    Promise.all(over.map((a) => AltitudeAlarm!.setAlarmEnabled(a.id, false)))
      .catch((e) => console.warn('Could not turn off alarms over the free limit', e))
      .finally(onChanged);
  }, [limited, alarms, onChanged]);

  useEffect(() => {
    if (!limited) return;
    const proPacks = new Set(AltitudeAlarm!.getQuotePacks().filter((p) => p.pro).map((p) => p.id));
    const enabled = AltitudeAlarm!.getEnabledQuotePacks();
    if (!enabled.some((id) => proPacks.has(id))) return;
    const kept = enabled.filter((id) => !proPacks.has(id));
    // Someone who only had Pro packs on gets the free one rather than no quotes at all.
    AltitudeAlarm!.setEnabledQuotePacks(kept.length > 0 ? kept : [FREE_QUOTE_PACK]);
  }, [limited]);
}
