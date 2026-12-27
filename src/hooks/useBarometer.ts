import { Barometer } from 'expo-sensors';
import { useCallback, useEffect, useRef, useState } from 'react';

import { pressureToAltitude, type AltitudeReading } from '@/lib/altitude';

const SAMPLE_WINDOW = 15; // ~3 s at 5 Hz
const DISPLAY_EVERY_N_SAMPLES = 5; // refresh the on-screen reading about once a second

/** Live air pressure, and a steady reading to record an altitude with. */
export function useBarometer() {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [pressure, setPressure] = useState<number | null>(null);
  const samples = useRef<number[]>([]);

  useEffect(() => {
    let sub: { remove(): void } | null = null;
    let cancelled = false;
    let count = 0;
    Barometer.isAvailableAsync().then((ok) => {
      if (cancelled) return;
      setAvailable(ok);
      if (!ok) return;
      Barometer.setUpdateInterval(200);
      sub = Barometer.addListener(({ pressure: p }) => {
        samples.current.push(p);
        if (samples.current.length > SAMPLE_WINDOW) samples.current.shift();
        if (count++ % DISPLAY_EVERY_N_SAMPLES === 0) setPressure(p);
      });
    });
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, []);

  /** Average of the last few seconds, so a single noisy sample doesn't skew the recording. */
  const record = useCallback((): AltitudeReading | null => {
    const s = samples.current;
    if (s.length < 5) return null;
    const avg = s.reduce((a, b) => a + b, 0) / s.length;
    return { pressure: avg, altitude: pressureToAltitude(avg), recordedAt: Date.now() };
  }, []);

  return { available, pressure, record };
}
