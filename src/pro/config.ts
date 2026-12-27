/**
 * RevenueCat settings. Both keys are public SDK keys (RevenueCat → Project settings → API keys),
 * which are meant to ship inside the app.
 *
 * Debug builds use the Test Store key, so purchases can be tried without Google Play. Release
 * builds use the Google Play key: the SDK deliberately crashes if it finds a Test Store key in a
 * release build.
 */
export const REVENUECAT_TEST_STORE_KEY = 'test_MpuHOZGhNqouhRHSYhtebGVBmSU'; // starts with "test_"
export const REVENUECAT_GOOGLE_PLAY_KEY = ''; // starts with "goog_"

export const revenueCatKey = __DEV__ ? REVENUECAT_TEST_STORE_KEY : REVENUECAT_GOOGLE_PLAY_KEY;

/** The RevenueCat entitlement that every Pro product grants. */
export const PRO_ENTITLEMENT = 'pro';

export const PRIVACY_POLICY_URL = 'https://shreyacc.github.io/altitude-alarm/privacy-policy.html';
export const PLAY_SUBSCRIPTIONS_URL =
  'https://play.google.com/store/account/subscriptions?package=com.altitudealarm.app';
