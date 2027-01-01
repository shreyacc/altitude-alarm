import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import Purchases, { type PurchasesPackage } from 'react-native-purchases';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PLAY_SUBSCRIPTIONS_URL, PRIVACY_POLICY_URL } from '@/pro/config';
import { ownedLine } from '@/pro/owned';
import { usePro } from '@/pro/ProProvider';

/** What Pro includes. Keep this in step with the features the app actually has. */
const FEATURES = [
  ['More alarms', 'Each with its own days, time and target floor.'],
  ['Wake-up stats', 'See how quickly you got out of bed, day by day.'],
  ['Your own alarm sound', 'Pick any sound, with volume that rises gently.'],
  ['Alarm screen themes', 'Four more looks for the ringing screen: Sunrise, Night, Forest and Ocean.'],
  ['Quote packs and streak freezes', 'Four more quote packs, and 2 freezes a month that keep your streak after an emergency stop.'],
] as const;

const T = Purchases.PACKAGE_TYPE;
const ORDER: string[] = [T.ANNUAL, T.SIX_MONTH, T.THREE_MONTH, T.TWO_MONTH, T.MONTHLY, T.WEEKLY, T.LIFETIME];

const UNIT: Record<string, string> = { DAY: 'day', WEEK: 'week', MONTH: 'month', YEAR: 'year' };

function describe(pkg: PurchasesPackage) {
  const p = pkg.product;
  const per = (label: string, every: string, note?: string | null) => ({ label, price: `${p.priceString} ${every}`, note });
  switch (pkg.packageType) {
    case T.ANNUAL:
      return per('Yearly', 'a year', p.pricePerMonthString ? `${p.pricePerMonthString} a month` : null);
    case T.SIX_MONTH:
      return per('6 months', 'every 6 months');
    case T.THREE_MONTH:
      return per('3 months', 'every 3 months');
    case T.TWO_MONTH:
      return per('2 months', 'every 2 months');
    case T.MONTHLY:
      return per('Monthly', 'a month');
    case T.WEEKLY:
      return per('Weekly', 'a week');
    case T.LIFETIME:
      return per('Lifetime', 'once', 'Pay once, keep Pro forever');
    default:
      return per(p.title, '');
  }
}

/** "7-day free trial", when the plan starts with one. */
function freeTrial(pkg: PurchasesPackage): string | null {
  const period = pkg.product.defaultOption?.freePhase?.billingPeriod;
  if (!period || !UNIT[period.unit]) return null;
  return `${period.value}-${UNIT[period.unit]} free trial`;
}

const isSubscription = (pkg: PurchasesPackage) => pkg.packageType !== T.LIFETIME;

export default function ProScreen() {
  const insets = useSafeAreaInsets();
  const pro = usePro();
  const packages = [...(pro.offering?.availablePackages ?? [])].sort(
    (a, b) => ORDER.indexOf(a.packageType) - ORDER.indexOf(b.packageType),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = packages.find((p) => p.identifier === selectedId) ?? packages[0] ?? null;
  const [busy, setBusy] = useState(false);

  const buy = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const result = await pro.purchase(selected);
      if (result === 'purchased') {
        Alert.alert('Welcome to Pro', 'Thank you for supporting Altitude Alarm.');
        router.back();
      } else if (result === 'pending') {
        Alert.alert('Payment pending', 'Pro starts as soon as Google Play confirms your payment.');
      }
    } catch (e) {
      Alert.alert('Purchase failed', e instanceof Error ? e.message : String((e as { message?: string }).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    setBusy(true);
    try {
      const restored = await pro.restore();
      Alert.alert(
        restored ? 'Pro restored' : 'Nothing to restore',
        restored ? 'Your Pro purchase is active again.' : 'No Pro purchase was found for your Google account.',
      );
    } catch (e) {
      Alert.alert('Restore failed', String((e as { message?: string }).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const hasRealPro = pro.isPro && !(__DEV__ && pro.devPretendPro);

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
          <Text style={styles.close}>✕</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <Text style={styles.title}>Altitude Alarm Pro</Text>
        <Text style={styles.subtitle}>Get up on time, every morning.</Text>

        <View style={styles.card}>
          {FEATURES.map(([name, detail]) => (
            <View key={name} style={styles.feature}>
              <Text style={styles.check}>✓</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.featureName}>{name}</Text>
                <Text style={styles.muted}>{detail}</Text>
              </View>
            </View>
          ))}
        </View>

        {hasRealPro ? (
          <View style={styles.card}>
            <Text style={styles.featureName}>
              {pro.owned?.lifetime ? 'You have Pro for life. Thank you!' : 'You have Pro. Thank you!'}
            </Text>
            {pro.owned && ownedLine(pro.owned) && (
              <Text style={pro.owned.billingIssue ? styles.warnText : styles.muted}>{ownedLine(pro.owned)}</Text>
            )}
            {(!pro.owned || pro.owned.hasSubscription) && (
              <Pressable onPress={() => Linking.openURL(pro.managementURL ?? PLAY_SUBSCRIPTIONS_URL)}>
                <Text style={styles.link}>Manage subscription</Text>
              </Pressable>
            )}
          </View>
        ) : pro.status === 'loading' ? (
          <ActivityIndicator style={{ marginVertical: 24 }} color="#0B5CAD" />
        ) : packages.length === 0 ? (
          <View style={[styles.card, styles.warn]}>
            <Text style={styles.warnText}>
              {pro.status === 'unavailable'
                ? 'Purchases aren’t available in this version of the app.'
                : 'Couldn’t load the Pro plans. Check your connection and try again.'}
            </Text>
            {pro.status === 'ready' && (
              <Pressable onPress={pro.reloadOfferings}>
                <Text style={styles.link}>Try again</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <>
            {packages.map((pkg) => {
              const d = describe(pkg);
              const trial = freeTrial(pkg);
              const on = pkg.identifier === selected?.identifier;
              return (
                <Pressable
                  key={pkg.identifier}
                  onPress={() => setSelectedId(pkg.identifier)}
                  style={[styles.plan, on && styles.planOn]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}>
                  <View style={[styles.radio, on && styles.radioOn]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.planLabel}>{d.label}</Text>
                    {(trial || d.note) && <Text style={styles.muted}>{trial ? `${trial}, then ${d.price}` : d.note}</Text>}
                  </View>
                  <Text style={styles.planPrice}>{d.price}</Text>
                </Pressable>
              );
            })}

            <Pressable
              onPress={buy}
              disabled={busy || !selected}
              style={({ pressed }) => [styles.buy, (pressed || busy) && { opacity: 0.6 }]}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buyText}>Continue</Text>}
            </Pressable>

            {selected && isSubscription(selected) && (
              <Text style={styles.fine}>
                {freeTrial(selected)
                  ? `After the free trial, ${describe(selected).price} until you cancel. `
                  : `${describe(selected).price} until you cancel. `}
                The subscription renews automatically. Cancel any time in Google Play → Payments & subscriptions →
                Subscriptions.
              </Text>
            )}
          </>
        )}

        {!hasRealPro && pro.status !== 'unavailable' && (
          <Pressable onPress={restore} disabled={busy}>
            <Text style={[styles.link, { textAlign: 'center' }]}>Restore purchases</Text>
          </Pressable>
        )}

        <Pressable onPress={() => Linking.openURL(PRIVACY_POLICY_URL)}>
          <Text style={[styles.fine, styles.underline]}>Privacy policy</Text>
        </Pressable>

        {__DEV__ && (
          <View style={[styles.card, styles.dev]}>
            <View style={styles.devRow}>
              <Text style={[styles.label, { flex: 1 }]}>Pretend I have Pro (dev builds only)</Text>
              <Switch value={pro.devPretendPro} onValueChange={pro.setDevPretendPro} />
            </View>
            <Text style={styles.muted}>RevenueCat: {pro.status}</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F4F6F8' },
  topBar: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 20, paddingVertical: 8 },
  close: { fontSize: 22, color: '#444' },
  content: { paddingHorizontal: 16, gap: 12 },
  title: { fontSize: 28, fontWeight: '700', color: '#111', textAlign: 'center' },
  subtitle: { fontSize: 16, color: '#555', textAlign: 'center', marginBottom: 4 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 16, gap: 12 },
  feature: { flexDirection: 'row', gap: 12 },
  check: { fontSize: 18, fontWeight: '700', color: '#0B5CAD', width: 20 },
  featureName: { fontSize: 16, fontWeight: '600', color: '#111' },
  label: { fontSize: 15, color: '#222' },
  muted: { color: '#666' },
  plan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 2,
    borderColor: '#fff',
  },
  planOn: { borderColor: '#0B5CAD' },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#9AA5B1' },
  radioOn: { borderColor: '#0B5CAD', borderWidth: 6 },
  planLabel: { fontSize: 16, fontWeight: '600', color: '#111' },
  planPrice: { fontSize: 15, fontWeight: '600', color: '#0B5CAD' },
  buy: { backgroundColor: '#0B5CAD', borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  buyText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  fine: { fontSize: 12, color: '#666', textAlign: 'center' },
  underline: { textDecorationLine: 'underline' },
  link: { color: '#0B5CAD', fontWeight: '600', fontSize: 15 },
  warn: { backgroundColor: '#FFF4E5' },
  warnText: { color: '#8A4B00' },
  dev: { backgroundColor: '#EEF1F4', gap: 6 },
  devRow: { flexDirection: 'row', alignItems: 'center' },
});
