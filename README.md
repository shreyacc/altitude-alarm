# Altitude Alarm

An Android alarm that rings at a set time and stops only when the barometer shows you have walked
to a target floor (and stayed there for a short cooldown).

## How it works

- **App UI** (`App.tsx`, React Native / Expo): record the start and target floors with the
  barometer, set the time, cooldown and repeat.
- **Native alarm** (`modules/altitude-alarm/android`, Kotlin, compiled into the app):
  - `AlarmScheduler`: `AlarmManager.setAlarmClock()` (exact, works in Doze).
  - `RingingService`: foreground service (`systemExempted`) that plays the alarm sound at max
    alarm volume, vibrates, and runs `FloorDetector`.
  - `FloorDetector`: altitude change relative to where ringing started; target = 80% of the
    recorded floor difference (min 1 m), held for the cooldown.
  - `RingingActivity`: full-screen screen over the lock screen, no dismiss button, 60 s
    emergency override.
  - `BootReceiver`: resumes ringing after a reboot mid-alarm; re-registers the alarm after boot.
- State is kept in device-protected storage so it works before the phone is unlocked.

## Commands

```sh
npx expo prebuild -p android          # regenerate ./android after app.json / native changes
cd android && ./gradlew :app:assembleDebug   # local debug APK (needs ANDROID_HOME)
npx expo start                         # dev server for the development build
npx eas-cli@latest build -p android --profile development   # cloud build instead of local
npx eas-cli@latest build -p android --profile production    # Play Store .aab
```

`./android` is generated; don't edit it by hand. Native code lives in `modules/altitude-alarm`.

## Play Store notes

- Declare **USE_EXACT_ALARM** (alarm clock is the core function), **USE_FULL_SCREEN_INTENT**
  and the **systemExempted** foreground service in Play Console.
- `uses-feature android.hardware.sensor.barometer required=true` limits the listing to phones
  with a barometer.
- The app cannot (and must not) block uninstalling or powering off; it resumes ringing after a
  reboot instead.
