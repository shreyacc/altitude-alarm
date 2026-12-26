# Publishing Altitude Alarm on Google Play

- [listing.md](listing.md): store listing text
- [console-answers.md](console-answers.md): what to enter in Play Console's forms and permission declarations
- [graphics/](graphics/): app icon, feature graphic and phone screenshots
- [../docs/privacy-policy.html](../docs/privacy-policy.html): the privacy policy, served by GitHub Pages
- [tools/](tools/): scripts that draw the icon and graphics (`make_icons.py`) and frame screenshots (`frame_shots.py`)

## Final testing (release build)

The release build plays the real alarm sound at full volume. It has no debug stop button, and you
must record both altitudes before you can set an alarm.

- [ ] Alarm sound plays at full volume, and the alarm volume goes back to what it was after the alarm stops
- [ ] Fresh install (uninstall first): permission prompts and the "Fix" buttons work
- [ ] Rings with the screen off and the phone locked
- [ ] Rings overnight (the phone idle for hours)
- [ ] Rings with Do Not Disturb on, and in silent or vibrate mode
- [ ] Rings with power saving mode on
- [ ] Rings after the app was swiped away from recent apps
- [ ] Phone restarted while an alarm is set: still rings on time
- [ ] Phone restarted while ringing: rings again after the restart
- [ ] Walking to the target floor and staying for the cooldown stops it
- [ ] Leaving the target floor before the cooldown ends doesn't stop it
- [ ] Emergency stop: 60-second wait, then tap again
- [ ] Alarm later today, tomorrow, and in the current minute
- [ ] "Repeat every day" rings again the next day; a one-time alarm doesn't
- [ ] Altitudes recorded in the morning still work for the next morning's alarm
- [ ] Optional: a phone from another brand

## Steps

1. Create a Google Play developer account: <https://play.google.com/console/signup>
   ($25 one time, with ID verification).
2. Create a free Expo account: <https://expo.dev/signup>
3. Turn on GitHub Pages: on the GitHub repo, go to Settings → Pages → Deploy from a branch → `main`, `/docs`.
   The privacy policy is then at <https://shreyacc.github.io/altitude-alarm/privacy-policy.html>
4. Log in to Expo on this computer: `npx eas-cli@latest login`, then link the project with `npx eas-cli@latest init`
5. Build the upload file: `npx eas-cli@latest build -p android --profile production`
   (the first time, let EAS create the upload key).
6. In Play Console, create the app (App, Free), then fill in the store listing and the App content forms
   from listing.md and console-answers.md.
7. Create a Google service account key for uploads, following
   <https://expo.fyi/creating-google-service-account>, and add it to Expo.
8. Upload: `npx eas-cli@latest submit -p android --latest` (goes to Internal testing).
9. Personal developer accounts only: run a closed test with at least 12 testers, opted in for 14 days in a row,
   then click "Apply for production" on the Dashboard.
10. Release to production, ideally as a staged rollout.
