/** Same formula as Android's SensorManager.getAltitude (standard atmosphere). */
export function pressureToAltitude(hPa: number): number {
  return 44330 * (1 - Math.pow(hPa / 1013.25, 1 / 5.255));
}

export type AltitudeReading = { pressure: number; altitude: number; recordedAt: number };

/** Closer than this, the barometer can't tell the two places apart reliably. */
export const MIN_ALTITUDE_DIFF_M = 1.0;
/** Dev builds can set an alarm without recording altitudes: it then asks you to go down this far. */
export const DEV_PLACEHOLDER_DIFF_M = -3;
/** Readings further apart in time than this may differ because the weather changed. */
export const MAX_READING_GAP_MS = 30 * 60_000;

/** What the app keeps in an alarm's `extra` field. */
export type AlarmExtra = { start: AltitudeReading | null; target: AltitudeReading | null };

export function readExtra(json: string): AlarmExtra {
  try {
    const o = JSON.parse(json) as Partial<AlarmExtra> | null;
    return { start: isReading(o?.start) ? o.start : null, target: isReading(o?.target) ? o.target : null };
  } catch {
    return { start: null, target: null };
  }
}

export const writeExtra = (extra: AlarmExtra) => JSON.stringify(extra);

function isReading(r: unknown): r is AltitudeReading {
  const x = r as AltitudeReading | null | undefined;
  return typeof x?.pressure === 'number' && typeof x.altitude === 'number' && typeof x.recordedAt === 'number';
}

/** "Go down 3.0 m". */
export const describeDiff = (diff: number) => `${diff < 0 ? 'Go down' : 'Go up'} ${Math.abs(diff).toFixed(1)} m`;
