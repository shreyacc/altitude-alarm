import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import Purchases, {
  DEVICE_IDENTIFIER_COLLECTION_MODE,
  LOG_LEVEL,
  type CustomerInfo,
  type PurchasesError,
  type PurchasesOffering,
  type PurchasesPackage,
} from 'react-native-purchases';

import AltitudeAlarm from '../../modules/altitude-alarm';
import { PRO_ENTITLEMENT, revenueCatKey } from './config';
import { ownedPro, type OwnedPro } from './owned';

/** 'pending': paid with a delayed method (such as cash); Pro starts once Google Play confirms it. */
export type PurchaseResult = 'purchased' | 'pending' | 'cancelled';

type ProStatus = 'loading' | 'ready' | 'unavailable';

type ProContextValue = {
  /** The user has Pro (in dev builds, also when "pretend Pro" is on). */
  isPro: boolean;
  /** 'unavailable' when no RevenueCat key is set or the SDK could not start. */
  status: ProStatus;
  /**
   * Whether isPro is known for sure: Google Play's answer (or RevenueCat's cached copy of it) has
   * arrived. Until then, take nothing away from the user for not having Pro.
   */
  knowsEntitlement: boolean;
  /** What's on sale: RevenueCat's current offering, or null if none could be loaded. */
  offering: PurchasesOffering | null;
  /** Where to manage the subscription, when the user has one. */
  managementURL: string | null;
  /** What the user has bought, or null without a real purchase (pretend Pro included). */
  owned: OwnedPro | null;
  purchase: (pkg: PurchasesPackage) => Promise<PurchaseResult>;
  /** Restores earlier purchases; resolves to whether the user has Pro afterwards. */
  restore: () => Promise<boolean>;
  reloadOfferings: () => Promise<void>;
  devPretendPro: boolean;
  setDevPretendPro: (on: boolean) => void;
};

const DEV_PRETEND_KEY = 'dev-pretend-pro';

const hasPro = (info: CustomerInfo | null) => !!info && info.entitlements.active[PRO_ENTITLEMENT] !== undefined;

/** Starts the SDK once, when the app loads. Returns false when purchases can't work. */
function startRevenueCat(): boolean {
  if (!revenueCatKey) return false;
  try {
    Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.WARN);
    Purchases.configure({
      apiKey: revenueCatKey,
      // Send no device identifiers: the app has no ads or attribution to need them.
      deviceIdentifierCollectionMode: DEVICE_IDENTIFIER_COLLECTION_MODE.MANUAL_ONLY,
    });
    return true;
  } catch (e) {
    console.warn('RevenueCat could not start', e);
    return false;
  }
}

const sdkStarted = startRevenueCat();

const ProContext = createContext<ProContextValue | null>(null);

/** Alarms a user without Pro can have switched on at once. */
export const FREE_ALARM_LIMIT = 1;

export function ProProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ProStatus>(sdkStarted ? 'loading' : 'unavailable');
  const [info, setInfo] = useState<CustomerInfo | null>(null);
  const [offering, setOffering] = useState<PurchasesOffering | null>(null);
  const [devPretendPro, setDevPretend] = useState(false);
  const [pretendLoaded, setPretendLoaded] = useState(!__DEV__);

  useEffect(() => {
    if (!__DEV__) return;
    AsyncStorage.getItem(DEV_PRETEND_KEY)
      .then((v) => setDevPretend(v === '1'))
      .finally(() => setPretendLoaded(true));
  }, []);

  const reloadOfferings = useCallback(async () => {
    if (!sdkStarted) return;
    try {
      setOffering((await Purchases.getOfferings()).current);
    } catch (e) {
      console.warn('Could not load offerings', e);
      setOffering(null);
    }
  }, []);

  useEffect(() => {
    if (!sdkStarted) return;
    let active = true;
    const listener = (i: CustomerInfo) => setInfo(i);
    Purchases.addCustomerInfoUpdateListener(listener);
    // The SDK answers from its cache when offline, so Pro keeps working without a connection.
    Purchases.getCustomerInfo()
      .then((i) => active && setInfo(i))
      .catch((e) => console.warn('Could not load customer info', e))
      .finally(() => active && setStatus('ready'));
    Purchases.getOfferings()
      .then((o) => active && setOffering(o.current))
      .catch((e) => console.warn('Could not load offerings', e));
    return () => {
      active = false;
      Purchases.removeCustomerInfoUpdateListener(listener);
    };
  }, []);

  const purchase = useCallback(async (pkg: PurchasesPackage): Promise<PurchaseResult> => {
    try {
      const { customerInfo } = await Purchases.purchasePackage(pkg);
      setInfo(customerInfo);
      return hasPro(customerInfo) ? 'purchased' : 'pending';
    } catch (e) {
      if ((e as PurchasesError).code === Purchases.PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return 'cancelled';
      throw e;
    }
  }, []);

  const restore = useCallback(async () => {
    const customerInfo = await Purchases.restorePurchases();
    setInfo(customerInfo);
    return hasPro(customerInfo);
  }, []);

  const setDevPretendPro = useCallback((on: boolean) => {
    setDevPretend(on);
    AsyncStorage.setItem(DEV_PRETEND_KEY, on ? '1' : '0');
  }, []);

  const isPro = hasPro(info) || (__DEV__ && devPretendPro);
  const knowsEntitlement = pretendLoaded && (info !== null || (__DEV__ && devPretendPro));

  // The alarm itself runs without the app (streak freezes, Pro quote packs), so it keeps the last
  // answer we had.
  useEffect(() => {
    if (knowsEntitlement) AltitudeAlarm?.setProActive(isPro);
  }, [isPro, knowsEntitlement]);

  const value = useMemo<ProContextValue>(
    () => ({
      isPro,
      // In dev builds, "pretend Pro" has to be read from storage before isPro means anything.
      status: status === 'ready' && !pretendLoaded ? 'loading' : status,
      knowsEntitlement,
      offering,
      managementURL: info?.managementURL ?? null,
      owned: ownedPro(info, PRO_ENTITLEMENT),
      purchase,
      restore,
      reloadOfferings,
      devPretendPro,
      setDevPretendPro,
    }),
    [
      isPro,
      knowsEntitlement,
      info,
      devPretendPro,
      pretendLoaded,
      status,
      offering,
      purchase,
      restore,
      reloadOfferings,
      setDevPretendPro,
    ],
  );

  return <ProContext.Provider value={value}>{children}</ProContext.Provider>;
}

export function usePro(): ProContextValue {
  const ctx = useContext(ProContext);
  if (!ctx) throw new Error('usePro must be used inside ProProvider');
  return ctx;
}
