import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/components/ui';
import { usePro } from '@/pro/ProProvider';
import AltitudeAlarm, { type RingingTheme } from '../../modules/altitude-alarm';

const DEFAULT_THEME = 'alarm-red';

/** How the ringing screen looks. Alarm red is free; the other themes come with Pro. */
export default function ThemesScreen() {
  const insets = useSafeAreaInsets();
  const pro = usePro();
  const [themes] = useState<RingingTheme[]>(() => AltitudeAlarm?.getRingingThemes() ?? []);
  const [chosen, setChosen] = useState(() => AltitudeAlarm?.getRingingTheme() ?? DEFAULT_THEME);

  // Without Pro a Pro theme stays chosen (it comes back with Pro), but the alarm shows the default.
  const inUse = pro.isPro || !themes.find((t) => t.id === chosen)?.pro ? chosen : DEFAULT_THEME;

  const choose = (t: RingingTheme) => {
    if (!AltitudeAlarm) return;
    if (t.pro && !pro.isPro) {
      // Still asking Google Play: don't send someone who has Pro to the paywall.
      if (pro.status !== 'loading') router.push('/pro');
      return;
    }
    AltitudeAlarm.setRingingTheme(t.id);
    setChosen(t.id);
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button">
          <Text style={styles.headerLink}>‹ Back</Text>
        </Pressable>
        <Text style={styles.h1}>Alarm screen</Text>
        <View style={{ minWidth: 60 }} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <Text style={styles.intro}>How the screen looks while your alarm rings.</Text>
        <View style={styles.grid}>
          {themes.map((t) => {
            const selected = t.id === inUse;
            const locked = t.pro && !pro.isPro;
            return (
              <View key={t.id} style={styles.cell}>
                <Pressable
                  onPress={() => choose(t)}
                  accessibilityRole="radio"
                  accessibilityLabel={`${t.name}${locked ? ', Pro' : ''}`}
                  accessibilityState={{ selected }}
                  style={({ pressed }) => [styles.frame, selected && styles.frameSelected, pressed && { opacity: 0.8 }]}>
                  <ThemeMock theme={t} />
                </Pressable>
                <View style={styles.nameRow}>
                  <Text style={styles.name}>{t.name}</Text>
                  {locked && <Text style={styles.proTag}>PRO</Text>}
                  {selected && <Text style={styles.inUse}>✓ In use</Text>}
                </View>
                <Pressable
                  onPress={() => AltitudeAlarm?.previewRingingTheme(t.id)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Preview ${t.name} full screen`}
                  style={({ pressed }) => pressed && { opacity: 0.6 }}>
                  <Text style={styles.link}>Preview</Text>
                </Pressable>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

/** A small copy of the ringing screen (RingingActivity) in a theme's colours. */
function ThemeMock({ theme: t }: { theme: RingingTheme }) {
  return (
    <View style={[styles.mock, { backgroundImage: `linear-gradient(180deg, ${t.top}, ${t.bottom})` }]}>
      <Text style={[styles.mockTitle, { color: t.text }]}>Go downstairs</Text>
      <Text style={[styles.mockDetail, { color: t.detail }]}>Moved 1.2 m of 2.4 m</Text>
      <View style={[styles.mockTrack, { backgroundColor: `${t.accent}59` }]}>
        <View style={[styles.mockFill, { backgroundColor: t.accent }]} />
      </View>
      <View style={{ flex: 1 }} />
      <View style={[styles.mockButton, { backgroundColor: t.button }]}>
        <Text style={[styles.mockButtonText, { color: t.buttonText }]}>Emergency stop</Text>
      </View>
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
  content: { padding: 16, gap: 12 },
  intro: { fontSize: 15, color: colors.body },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 16 },
  cell: { width: '48%', gap: 6 },
  frame: { borderRadius: 16, borderWidth: 3, borderColor: 'transparent', padding: 3 },
  frameSelected: { borderColor: colors.primary },
  mock: { height: 230, borderRadius: 12, overflow: 'hidden', paddingHorizontal: 10, paddingTop: 22, paddingBottom: 12 },
  mockTitle: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  mockDetail: { fontSize: 11, textAlign: 'center', marginTop: 8, marginBottom: 8 },
  mockTrack: { height: 5, borderRadius: 3, overflow: 'hidden' },
  mockFill: { width: '50%', height: '100%' },
  mockButton: { borderRadius: 6, paddingVertical: 7, alignItems: 'center' },
  mockButtonText: { fontSize: 11, fontWeight: '700' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  name: { fontSize: 15, fontWeight: '600', color: colors.text },
  inUse: { fontSize: 13, fontWeight: '600', color: colors.primary },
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
