# Play Console answers (Policy → App content)

What to enter in each form, based on what the app actually does.

## Privacy policy

URL: <https://shreyacc.github.io/altitude-alarm/privacy-policy.html>
(It works once GitHub Pages is turned on for the repo: Settings → Pages → Deploy from a branch → main, /docs.)

## Ads

No, the app does not contain ads.

## App access

All functionality is available without any special access (there is no login).

If the form has room for instructions, add the reviewer notes at the end of this file.

## Content rating

- Category: All other app types (Utility, Productivity, Communication or Other)
- Every content question (violence, sexuality, language, drugs, gambling and so on): No
- Users can interact or share content: No
- Shares the user's location: No
- Digital purchases: No

Expected rating: Everyone / PEGI 3.

## Target audience and content

- Age groups: 18 and over. Adding 13–15 and 16–17 is also fine. Don't select any group under 13, so Google's Families rules don't apply.
- Appeals to children: No

## Data safety

- Does your app collect or share any of the required user data types? **No**
  (Nothing leaves the phone. Data that stays on the device doesn't count as collected.)
- The form then skips the encryption and deletion questions.
- No accounts, so the account deletion question doesn't apply.

## Advertising ID

No, the app doesn't use an advertising ID.

## Government apps / Financial features / Health / News

None or No, for each.

## Exact alarm permission (USE_EXACT_ALARM)

Core functionality: **Alarm clock**

> Altitude Alarm is an alarm clock. The user sets a wake-up time and the app must ring at
> exactly that time, which needs an exact alarm. An inexact alarm could ring several minutes
> late, which defeats the purpose of an alarm clock.

## Full-screen intent permission (USE_FULL_SCREEN_INTENT)

Use: **Alarm**

> When the user's alarm goes off, the app shows its alarm screen over the lock screen. That
> screen tells the user which way to walk and how far they have gone, and it has the emergency
> stop button.

## Foreground service permission (FOREGROUND_SERVICE_SYSTEM_EXEMPTED)

Type: **System exempted** (for alarm apps that hold the exact alarm permission and use a
foreground service to keep an alarm going)

Description:

> The foreground service runs only while an alarm the user set is ringing. It plays the alarm
> sound, vibrates and reads the barometer to detect when the user has walked to the floor
> they chose. It stops as soon as the alarm stops, either when the user reaches that floor and
> stays there for the cooldown, or when they use the emergency stop.

User impact if the system defers or interrupts the task:

> The alarm would stop ringing before the user is awake and out of bed, which is the whole
> purpose of the app.

Video: a short screen recording showing the alarm ringing, the alarm screen and the
notification, uploaded as an unlisted YouTube video or a shared Google Drive link.

## Reviewer notes (how to test the app)

> No login is needed. The phone must have a barometer.
>
> 1. Tap Record next to "Start altitude" with the phone at one height, then go up or down at
>    least one floor (or at least 1 m) and tap Record next to "Target altitude".
> 2. Go back to the start height and tap "Test: ring now". The alarm rings and shows the alarm
>    screen.
> 3. To stop it, walk to the target height and stay there for the cooldown (8 seconds by
>    default), or tap "Emergency stop", wait 60 seconds and tap it again.
>
> To try a real alarm, pick a time on the wheels and tap "Set alarm".
