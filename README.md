<!--
	. . . . . . . .  . . . . . . . .
	. . . . . . . .  . . . . . . . .
	. .   . .   . .  . .
	. .   . .   . .  . .
	. .   . .   . .              . .
	. .   . .   . .              . .
	. .   . .   . .  . . . . . . . .
	. .   . .   . .  . . . . . . . .
  -->

<p align="center">
	<img alt="Countdown" src="assets/images/icon.png">
</p>

<h1 align="center">Countdown</h1>

<p align="center">
	An Offline, Open-Source Horror Countdown Timer for Android, iPad, and iPhone
</p>

<p align="center">
	<a href="https://apps.apple.com/app/id6797364187" target="_blank">App Store</a>
	 ·
	<a href="https://play.google.com/store/apps/details?id=com.murasanca.Countdown" target="_blank">Google Play</a>
</p>

## Overview

Countdown is an open-source horror countdown timer for Android, iPad, and iPhone. It presents a fictional death countdown in a dark, full-screen interface. The timer runs offline and does not use personal information to assign a deadline.

Countdown generates a deadline on the device, preserves it between launches, and starts a new countdown as the current one expires. Leading time units turn red when they reach zero. Optional haptics mark those transitions, and an optional heartbeat follows the timer's second-by-second rhythm.

When notifications are enabled and permitted by the operating system, Countdown schedules a reminder 24 hours after the latest session begins and an expiry alert for the end of the current countdown. The operating system controls notification delivery.

Last Words is a private, on-device notes space. Create, delete, edit, pin, and share notes without an account or cloud service.

Countdown is fictional entertainment and cannot predict anyone's lifespan.

## Features

- **Ad-Free Experience:** Use Countdown without accounts, ads, analytics, subscriptions, or tracking.
- **Atmospheric Feedback:** Hear a synchronized heartbeat, feel optional haptics, and see leading time units turn red.
- **Dark Interface:** Read the timer on a black background designed for a cinematic horror experience.
- **Full-Screen Display:** Store builds hide system bars for an immersive view. Expo Go on iOS retains control of its status bar.
- **Last Words:** Create, delete, edit, pin, and share notes stored on the device.
- **Local Fate Timeline:** Review recorded countdown, notification, sharing, sound, and vibration events in Logs.
- **Local Persistence:** Keep your deadline, notes, settings, and timeline across app launches.
- **Native Snapshot Sharing:** Share a PNG of the countdown through the system share sheet.
- **Offline Operation:** Run the timer and use local features without an internet connection.
- **Open-Source Code:** Inspect the project under the license described below.
- **Permission-Aware Notifications:** Enable or disable the scheduled reminders together, subject to the device's notification permissions.
- **Responsive Layout:** Use Countdown on supported Android and iOS phones and tablets. Controls respect screen insets.
- **Second-Synchronized Audio:** Hear a heartbeat aligned with visible second transitions when sound is enabled.
- **Settings:** Control haptic feedback, heartbeat audio, and local notifications separately.
- **Time Breakdown:** View remaining time in days, hours, minutes, seconds, and years.

## Feature Access

- **Last Words:** Tap the document icon in the lower-right corner to open your notes.
- **Logs:** Tap the vertical ellipsis in the upper-right corner or swipe inward from the right edge below the top controls to open the event timeline.
- **Settings:** Tap the menu icon in the upper-left corner or swipe inward from the left edge below the top controls to adjust notifications, sound, and vibration.
- **Snapshot Sharing:** Tap the share icon in the lower-left corner to open the system share sheet with a PNG of the current countdown.

## Privacy

Countdown keeps your deadline, event timeline, Last Words notes, and preferences on the device. It does not collect personal information, display advertising, require an account, run analytics, or track users. Internet access is not required for the countdown or notes. It may be needed when opening external links or sharing through a service you choose.

Read the complete [Countdown Privacy Policy](https://murasanca.com/PrivacyPolicyCountdown/).

## Development

Install the locked dependencies, then run the command for your target platform or use the type check:

```bash
npm ci
npm run android
npm run ios
npm run typecheck
```

Countdown uses Continuous Native Generation with Expo SDK 58. The build generates Android and iOS projects from `app.json`, config plugins, and version-specific dependency patches. Generated native projects are not committed. Keep the Android resource inputs in `plugins/android-res/`; the build copies them into the generated project.

## License

Countdown is open source under the GNU Affero General Public License v3. See the [LICENSE](LICENSE). The bundled Android text-field resources have a separate [license notice](plugins/ANDROID_RESOURCE_NOTICE.md).

## Technology

- Expo
- React Native
- TypeScript

## Why Countdown

Countdown is for people looking for a fictional death timer rather than a calendar, deadline tracker, or prediction tool. Open it to see the countdown without setup, and use Last Words when you want a private place for a note.

The horror timer, notes, and recent activity work offline. The app leaves the decision to share a note or snapshot to you.

<hr>
<img alt="ms" src="https://raw.githubusercontent.com/murasanca/Database/main/MS/msW1024x256.png">
<p align="center">
	<a href="mailto:murasanca@pm.me" target="_blank">murasanca@pm.me</a>
	<br>
	Murat Sancak
	<br>
	<a href="https://www.murasanca.com" target="_blank">murasanca</a>
	<br>
	∞
</p>
