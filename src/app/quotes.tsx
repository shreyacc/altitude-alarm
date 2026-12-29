import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/components/ui';
import { usePro } from '@/pro/ProProvider';
import AltitudeAlarm, { type QuotePack } from '../../modules/altitude-alarm';

const SAMPLES = 2;

/** Which quote packs the done screen draws from. One pack is free; the rest come with Pro. */
export default function QuotesScreen() {
  const insets = useSafeAreaInsets();
  const pro = usePro();
  const [packs] = useState<QuotePack[]>(() => AltitudeAlarm?.getQuotePacks() ?? []);
  const [enabled, setEnabled] = useState<string[]>(() => AltitudeAlarm?.getEnabledQuotePacks() ?? []);
  const [expanded, setExpanded] = useState<string | null>(null);

  const toggle = (pack: QuotePack, on: boolean) => {
    if (!AltitudeAlarm) return;
    if (on && pack.pro && !pro.isPro) {
      // Still asking Google Play: don't send someone who has Pro to the paywall.
      if (pro.status !== 'loading') router.push('/pro');
      return;
    }
    const next = on ? [...enabled.filter((id) => id !== pack.id), pack.id] : enabled.filter((id) => id !== pack.id);
    AltitudeAlarm.setEnabledQuotePacks(next);
    setEnabled(AltitudeAlarm.getEnabledQuotePacks());
  };

  const total = packs.filter((p) => enabled.includes(p.id)).reduce((n, p) => n + p.quotes.length, 0);

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button">
          <Text style={styles.headerLink}>‹ Back</Text>
        </Pressable>
        <Text style={styles.h1}>Morning quotes</Text>
        <View style={{ minWidth: 60 }} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <Text style={styles.intro}>
          When you reach your floor, the alarm screen shows a quote from the packs you turn on.
        </Text>
        <Text style={styles.status}>
          {total === 0 ? 'Quotes are off' : `${total} quotes on`}
        </Text>

        {packs.map((p) => {
          const locked = p.pro && !pro.isPro;
          const on = enabled.includes(p.id) && !locked;
          const open = expanded === p.id;
          const shown = open ? p.quotes : p.quotes.slice(0, SAMPLES);
          return (
            <View key={p.id} style={styles.card}>
              <View style={styles.packHead}>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={styles.nameRow}>
                    <Text style={styles.h2}>{p.name}</Text>
                    {locked && <Text style={styles.proTag}>PRO</Text>}
                  </View>
                  <Text style={styles.muted}>{p.description}</Text>
                </View>
                <Switch
                  value={on}
                  onValueChange={(v) => toggle(p, v)}
                  accessibilityLabel={`${p.name} quotes`}
                />
              </View>

              <View style={styles.samples}>
                {shown.map((q) => (
                  <Text key={q} style={styles.quote}>
                    {'\u201C'}
                    {q}
                    {'\u201D'}
                  </Text>
                ))}
              </View>

              {p.quotes.length > SAMPLES && (
                <Pressable
                  onPress={() => setExpanded(open ? null : p.id)}
                  hitSlop={8}
                  accessibilityRole="button"
                  style={({ pressed }) => pressed && { opacity: 0.6 }}>
                  <Text style={styles.link}>{open ? 'Show fewer' : `Show all ${p.quotes.length}`}</Text>
                </Pressable>
              )}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerLink: { color: colors.primary, fontSize: 16, fontWeight: '600', minWidth: 60 },
  h1: { fontSize: 20, fontWeight: '700', color: colors.text },
  h2: { fontSize: 18, fontWeight: '600', color: colors.text },
  content: { padding: 16, gap: 12 },
  intro: { fontSize: 15, color: colors.body },
  status: { fontSize: 15, fontWeight: '600', color: colors.primary },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 16, gap: 12 },
  packHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  muted: { color: colors.muted },
  samples: {
    gap: 8,
    borderLeftWidth: 3,
    borderLeftColor: colors.primarySoft,
    paddingLeft: 12,
  },
  quote: { fontSize: 15, color: colors.body, fontStyle: 'italic', lineHeight: 21 },
  link: { color: colors.primary, fontWeight: '600', fontSize: 15 },
  proTag: {
    color: colors.primary,
    backgroundColor: colors.primarySoft,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: 'hidden',
  },
});
