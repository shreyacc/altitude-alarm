# Setting up Pro purchases (RevenueCat + Google Play)

The app checks a RevenueCat entitlement called `pro`. Every Pro product, whether yearly,
monthly or lifetime, grants that entitlement. The upgrade screen shows the packages in
RevenueCat's current offering.

## 1. Now: RevenueCat Test Store (no Google Play needed)

This part is optional. It only lets you try the purchase flow in development builds before Google
Play is ready. Without it, development builds use the "Pretend I have Pro" switch instead.

1. Create a free account at <https://app.revenuecat.com> and a project named "Altitude Alarm".
2. Find the Test Store: in the sidebar, open **Apps and providers** and look in the
   **Test configuration** section. New projects often have one already; if not, create one there.
   Its API key (starts with `test_`) is shown in the same place.
3. **Product catalog → Products**: create these Test Store products. They can't be edited after
   saving, so check each one before you save it.
   - `pro_yearly`: subscription, 1 year
   - `pro_monthly`: subscription, 1 month
   - `pro_lifetime`: non-consumable (one-time purchase)
4. **Product catalog → Entitlements**: create `pro` and attach all three products.
5. **Product catalog → Offerings**: use the `default` offering (create it if there isn't one, and
   make it current) with three packages: Annual → `pro_yearly`, Monthly → `pro_monthly`,
   Lifetime → `pro_lifetime`.
6. Send me the Test Store API key, or paste it into `REVENUECAT_TEST_STORE_KEY` in
   `src/pro/config.ts`.

Test subscriptions renew quickly, a few times only (every 5 minutes for monthly, up to an hour
for yearly), and then end by themselves.

Development builds ("Altitude Dev") then show the real upgrade screen. Purchases open a Test Store
dialog where you choose whether the purchase succeeds, fails or is cancelled. Nobody is charged.

## 2. Later: real Google Play products

These steps need the app to exist in Play Console, and an uploaded build that includes billing,
which any build from now on does.

1. Play Console → Settings → Payments profile: set one up so Google can pay you.
2. Play Console → Monetize with Play → Products:
   - Subscriptions: create `pro` with two base plans, `yearly` and `monthly`, and set their prices.
     You can add a free trial as an offer on a base plan.
   - One-time products: create `pro_lifetime` and set its price.
3. RevenueCat → Apps & providers → add a Google Play app with package `com.altitudealarm.app`.
   Upload a Google Cloud service account key that has access to the app in Play Console. RevenueCat
   shows the permissions it needs.
4. Import the Play products in RevenueCat, attach them to the `pro` entitlement, and add them to the
   `default` offering's packages next to the Test Store ones.
5. Copy the Google Play API key (starts with `goog_`) into `REVENUECAT_GOOGLE_PLAY_KEY` in
   `src/pro/config.ts`.
6. Play Console → Settings → License testing: add your Google account so your test purchases
   aren't charged.

## 3. Before releasing Pro

- Privacy policy: updated in docs/privacy-policy.html (effective 1 January 2027). It covers Google
  Play and RevenueCat: RevenueCat gets a random app user ID, basic technical details (make and
  model, Android and app versions, languages, Play country) and the purchase history, and works out
  the country from the IP address. The app sends it no Android ID or advertising ID.
  Update it again if the app ever sends RevenueCat anything else.
- Update the Data safety form to match: see console-answers.md (purchase history, approximate
  location and the random app user ID, collected by RevenueCat as a service provider).
- Content rating questionnaire: answer "Yes" to digital purchases (already in console-answers.md).
- Make sure the feature list on the upgrade screen (`src/app/pro.tsx`) only names features the app
  actually has.
