import { memo, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Animated,
  PixelRatio,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { WheelSound } from '../../modules/altitude-alarm';

/**
 * Row height. Android snaps to a whole number of physical pixels (it truncates the interval), so a
 * row that isn't a whole number of pixels drifts off the snap grid: at 1.875x, 36 dp is 67.5 px but
 * snaps every 67 px, half a row off after ~60 rows. Rounding the row to whole pixels keeps every
 * snap point exactly on a row.
 */
const DENSITY = PixelRatio.get();
const ITEM_PX = Math.round(36 * DENSITY);
const ITEM_H = ITEM_PX / DENSITY;
/** Slightly over ITEM_H so the native truncation lands on ITEM_PX, not ITEM_PX - 1. */
const SNAP_INTERVAL = (ITEM_PX + 0.01) / DENSITY;

/**
 * Looping wheels scroll over a strip about this many rows long, starting in the middle. The strip
 * is an empty spacer (the numbers are drawn separately), so its length costs nothing.
 */
const LOOP_ROWS = 1200;
/** After a spin stops near an end of the strip, wait this long, then move back to the middle. */
const RECENTER_DELAY_MS = 250;
/** If a drag ends without a fling, settle after this long. */
const DRAG_END_SETTLE_MS = 220;
/** A tap's animated scroll takes ~250 ms; settle by this time even if its end event is lost. */
const TAP_SETTLE_MS = 1000;

type Props<T> = {
  values: readonly T[];
  selectedIndex: number;
  onChange: (index: number) => void;
  format?: (value: T) => string;
  width?: number;
  /** Wrap around (past the last value comes the first). */
  loop?: boolean;
  /** Visible rows. */
  rows?: 3 | 5;
};

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

/**
 * A scroll wheel with momentum, snapping, looping and a tick sound per value.
 *
 * The native ScrollView only provides the touch handling and physics: its content is an empty
 * spacer. The numbers are drawn on top by two small layers (dim, and bold inside the centre band)
 * that the native animation driver slides by the scroll offset, wrapped to one lap of values for
 * looping wheels. The tick sounds are played natively by WheelSound as rows pass the centre.
 * So JavaScript does nothing while a wheel spins: it only commits the value once it stops.
 */
function WheelPickerImpl<T>({
  values,
  selectedIndex,
  onChange,
  format = String,
  width = 64,
  loop = false,
  rows = 5,
}: Props<T>) {
  const n = values.length;
  const repeat = loop ? Math.max(3, Math.ceil(LOOP_ROWS / n)) : 1;
  const midCopy = Math.floor(repeat / 2);
  const total = n * repeat;
  const half = (rows - 1) / 2;
  const pad = half * ITEM_H;
  const homeRow = (i: number) => midCopy * n + i;
  const rowAt = (y: number) => Math.max(0, Math.min(total - 1, Math.round(y / ITEM_H)));

  const ref = useRef<ComponentRef<typeof Animated.ScrollView>>(null);
  const [initialRow] = useState(() => homeRow(selectedIndex));
  const [scrollY] = useState(() => new Animated.Value(initialRow * ITEM_H));
  /** Last known resting (or drag start/end) offset. Not updated per frame. */
  const lastY = useRef(initialRow * ITEM_H);
  const moving = useRef(false); // from finger down until the wheel has settled
  const momentum = useRef(false);
  const selected = useRef(selectedIndex);
  const timers = useRef<{
    drag?: ReturnType<typeof setTimeout>;
    recenter?: ReturnType<typeof setTimeout>;
    tap?: ReturnType<typeof setTimeout>;
  }>({});

  // Latest onChange, so a stale closure never commits.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    const t = timers.current;
    return () => {
      clearTimeout(t.drag);
      clearTimeout(t.recenter);
      clearTimeout(t.tap);
    };
  }, []);

  const scrollToRow = (row: number, animated: boolean) =>
    (ref.current as unknown as { scrollTo(o: { y: number; animated: boolean }): void } | null)?.scrollTo({
      y: row * ITEM_H,
      animated,
    });

  /** Instant move (silent, no commit). */
  const jumpTo = (row: number) => {
    lastY.current = row * ITEM_H;
    scrollToRow(row, false);
  };

  // Follow outside changes (e.g. saved settings loading after the first render).
  useEffect(() => {
    if (selectedIndex === selected.current) return;
    selected.current = selectedIndex;
    if (!moving.current) jumpTo(homeRow(selectedIndex));
  }, [selectedIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  // Scroll offset -> animated value on the native thread (drives the drawn numbers).
  const onScroll = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true }),
    [scrollY],
  );
  // Looping wheels: the offset within one lap of values; the layers repeat every lap.
  const shift = useMemo(
    () => Animated.multiply(loop ? Animated.modulo(scrollY, n * ITEM_H) : scrollY, -1),
    [loop, n, scrollY],
  );

  const finish = (y: number) => {
    clearTimeout(timers.current.drag);
    clearTimeout(timers.current.tap);
    moving.current = false;
    momentum.current = false;
    lastY.current = y;
    const r = rowAt(y);
    const i = r % n;

    if (i !== selected.current) {
      selected.current = i;
      onChangeRef.current(i);
    }
    // Looping wheels: near an end of the strip, move back to the middle once fully stopped. The
    // drawn numbers depend only on the position within a lap, so this is invisible (and silent).
    const copy = Math.floor(r / n);
    if (loop && (copy <= 1 || copy >= repeat - 2)) {
      clearTimeout(timers.current.recenter);
      timers.current.recenter = setTimeout(() => {
        if (!moving.current) jumpTo(homeRow(i));
      }, RECENTER_DELAY_MS);
    }
  };

  // Tap a row to select it. The spacer is the touch target; the tap position gives the row. The
  // animated scroll sends momentum begin/end events like a fling and commits in finish().
  const onTap = (e: GestureResponderEvent) => {
    const target = Math.max(0, Math.min(total - 1, Math.floor(e.nativeEvent.locationY / ITEM_H)));
    if (target === rowAt(lastY.current)) return;
    clearTimeout(timers.current.recenter);
    moving.current = true;
    scrollToRow(target, true);
    // Safety net in case the end event never arrives.
    clearTimeout(timers.current.tap);
    timers.current.tap = setTimeout(() => {
      if (moving.current) finish(target * ITEM_H);
    }, TAP_SETTLE_MS);
  };

  // Dim rows: for looping wheels one lap plus the rows visible around it, starting `half` rows
  // before value 0, so at lap offset 0 value 0 sits in the centre. Otherwise just the values.
  const dimLabels = useMemo(
    () =>
      loop
        ? Array.from({ length: n + rows }, (_, k) => format(values[(((k - half) % n) + n) % n]))
        : values.map(format),
    [loop, n, rows, half, values, format],
  );
  // Bold rows seen through the centre band: one lap plus one row for the wrap.
  const boldLabels = useMemo(
    () => (loop ? Array.from({ length: n + 1 }, (_, k) => format(values[k % n])) : values.map(format)),
    [loop, n, values, format],
  );

  return (
    <View style={{ height: ITEM_H * rows, width, overflow: 'hidden' }}>
      <WheelSound style={StyleSheet.absoluteFill} rowHeightPx={ITEM_PX} lapRows={loop ? n : 0}>
        <Animated.ScrollView
          ref={ref}
          style={styles.fill}
          nestedScrollEnabled
          overScrollMode="never"
          showsVerticalScrollIndicator={false}
          snapToInterval={SNAP_INTERVAL}
          decelerationRate="normal"
          contentContainerStyle={{ paddingVertical: pad }}
          contentOffset={{ x: 0, y: initialRow * ITEM_H }}
          onLayout={() => jumpTo(rowAt(lastY.current))}
          scrollEventThrottle={16}
          onScroll={onScroll}
          onScrollBeginDrag={(e: ScrollEvent) => {
            clearTimeout(timers.current.drag);
            clearTimeout(timers.current.recenter);
            clearTimeout(timers.current.tap);
            moving.current = true;
            lastY.current = e.nativeEvent.contentOffset.y;
          }}
          onScrollEndDrag={(e: ScrollEvent) => {
            // Settle here only if no fling (momentum) starts.
            lastY.current = e.nativeEvent.contentOffset.y;
            clearTimeout(timers.current.drag);
            timers.current.drag = setTimeout(() => {
              if (!momentum.current) finish(lastY.current);
            }, DRAG_END_SETTLE_MS);
          }}
          onMomentumScrollBegin={() => {
            clearTimeout(timers.current.drag);
            momentum.current = true;
            moving.current = true;
          }}
          onMomentumScrollEnd={(e: ScrollEvent) => finish(e.nativeEvent.contentOffset.y)}>
          {/* No system click on tap: the wheel plays its own tick as it moves to the tapped row. */}
          <Pressable style={{ height: total * ITEM_H }} onPress={onTap} android_disableSound />
        </Animated.ScrollView>
      </WheelSound>

      {/* Dim numbers, slid natively with the scroll. */}
      <Animated.View
        pointerEvents="none"
        style={[styles.layer, { paddingTop: loop ? 0 : pad, transform: [{ translateY: shift }] }]}>
        {dimLabels.map((label, k) => (
          <View key={k} style={styles.item}>
            <Text style={styles.dim}>{label}</Text>
          </View>
        ))}
      </Animated.View>

      {/* Centre band: opaque, shows the bold numbers slid the same way. */}
      <View pointerEvents="none" style={[styles.band, { top: pad }]}>
        <Animated.View style={{ transform: [{ translateY: shift }] }}>
          {boldLabels.map((label, k) => (
            <View key={k} style={styles.item}>
              <Text style={styles.selected}>{label}</Text>
            </View>
          ))}
        </Animated.View>
      </View>

      {/* Fade towards the top and bottom edges. */}
      <Fade position="top" height={pad} />
      <Fade position="bottom" height={pad} />
    </View>
  );
}

export const WheelPicker = memo(WheelPickerImpl) as typeof WheelPickerImpl;

const FADE_STEPS = [0.85, 0.6, 0.35, 0.12];

/** Static white bands of decreasing opacity over the outer rows (cheap stand-in for a gradient). */
function Fade({ position, height }: { position: 'top' | 'bottom'; height: number }) {
  if (height <= 0) return null;
  const h = height / FADE_STEPS.length;
  return (
    <View pointerEvents="none" style={[styles.fade, position === 'top' ? { top: 0 } : { bottom: 0 }, { height }]}>
      {(position === 'top' ? FADE_STEPS : [...FADE_STEPS].reverse()).map((a, k) => (
        <View key={k} style={{ height: h, backgroundColor: `rgba(255,255,255,${a})` }} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  item: { height: ITEM_H, alignItems: 'center', justifyContent: 'center' },
  dim: { fontSize: 18, fontWeight: '500', color: '#7C8FA6' },
  selected: { fontSize: 22, fontWeight: '700', color: '#0B5CAD' },
  layer: { position: 'absolute', top: 0, left: 0, right: 0 },
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: ITEM_H,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#E8EEF5',
  },
  fade: { position: 'absolute', left: 0, right: 0 },
});
