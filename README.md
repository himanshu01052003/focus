# Focus

Focus is a local-first Pomodoro timer and task planner for Android, Ubuntu, Windows, and macOS. Plan work one day at a time, run focus and break sessions, and see where your time went. [Download Focus](https://github.com/himanshu01052003/focus/releases/latest)

![The Focus desktop room showing the timer, scheduled tasks, and today's activity](docs/screenshots/desktop-focus-room.jpg)

## What makes Focus different

- **A timer and a daily plan in the same workspace.** Schedule tasks for specific dates, set tasks to repeat every day, and estimate how many rounds each task needs.
- **Recover an interrupted round.** Resume from the time remaining, or start a new round and keep the work already done as extra focus time without counting it as a completed round.
- **Use it offline or across devices.** Continue offline to keep data on one device, or sign in to sync tasks and focus history with Firebase.
- **See more than a countdown.** Review focus history by date or project, export CSV reports, and save reusable task templates.
- **Hear the Android alarm with the screen locked.** The Android app uses a system alarm receiver. Alarm and notification settings can affect delivery.

## Features

| Area | What you can do |
| --- | --- |
| **Pomodoro timer** | Set focus, short-break, and long-break lengths, choose how many rounds come before a long break, and turn on automatic transitions and reminders. |
| **Interrupted rounds** | Resume from the time remaining, or start a new round and record the elapsed focus time separately in your reports. |
| **Task planning** | Schedule tasks by date, repeat them daily, add notes, group them by project, estimate focus rounds, and see the estimated finish time for the queue. |
| **Reusable templates** | Save tasks from a queue as a template and add them to another day. |
| **Reports and export** | Browse daily, weekly, monthly, and yearly reports. Filter by project, view completed rounds and extra time, and export session history as CSV. |
| **Sounds and notifications** | Choose an alarm and adjust its volume and repeat count. Use ticking, white noise, or brown noise while focusing. Android uses a native alarm receiver for alerts when the screen is locked, subject to device permissions. |
| **Appearance and desktop controls** | Choose a light, dark, or system theme, set colors for each timer mode, switch between 12- and 24-hour clocks, and use a compact desktop timer and keyboard shortcuts. |
| **Offline use and optional sync** | Use Focus on one device without an account, or sign in with a verified email to sync tasks, projects, templates, and focus history through Firebase. |
| **Desktop integrations** | Import Todoist tasks and send completion changes back to Todoist. Optionally send timer events to an HTTPS webhook you configure. |

## Install Focus

The first GitHub release is tagged **v1.0.0**. Its downloads report app version **1.5.0**. Each platform guide shows the exact file to download and the Focus screen you should see after launch.

| Platform | Download | Guide |
| --- | --- | --- |
| Android | [Firebase APK](https://github.com/himanshu01052003/focus/releases/download/v1.0.0/focus-android-1.5.0-firebase.apk) | [Android](#android) |
| Ubuntu x64 | [DEB](https://github.com/himanshu01052003/focus/releases/download/v1.0.0/focus_1.5.0_amd64.deb) | [Ubuntu](#ubuntu) |
| Windows x64 | [ZIP](https://github.com/himanshu01052003/focus/releases/download/v1.0.0/Focus-1.5.0-Windows-x64.zip) | [Windows](#windows) |
| macOS | [Apple silicon](https://github.com/himanshu01052003/focus/releases/download/v1.0.0/Focus-1.5.0-mac-arm64.zip) · [Intel](https://github.com/himanshu01052003/focus/releases/download/v1.0.0/Focus-1.5.0-mac-x64.zip) | [macOS](#macos) |

### Android

![Android download reference showing the APK filename and Firebase package ID](docs/screenshots/android-package.jpg)

1. Download the APK directly to your phone and open it from **Downloads** in your file manager.
2. If Android blocks the install, open the prompt’s **Settings** and allow installs from that file manager for this installation. Return to the APK and tap **Install**.
3. Tap **Open**. Sign in and verify your email to sync, or choose **Continue offline**. Allow notifications and, if prompted, exact alarms if you want timer alerts when the screen is locked.

<img src="docs/screenshots/android-sign-in.jpg" alt="Focus Android layout with email and password fields, create account and reset password controls, and Continue offline" width="285">

The screenshot shows the Android release UI at phone size. The APK installs over the **Firebase edition** of Focus. If you use the older Appwrite edition, keep it installed until you’ve confirmed your tasks and history in the Firebase edition. For a migrated account, choose **Set or reset password** with your original email.

### Ubuntu

![Ubuntu download reference showing the amd64 DEB and the apt install command](docs/screenshots/ubuntu-package.jpg)

1. Download the DEB and open a terminal in the folder that contains it. The example assumes it’s in **Downloads**.
2. Install the package. Enter your Ubuntu password if prompted.

   ```bash
   cd ~/Downloads
   sudo apt install ./focus_1.5.0_amd64.deb
   ```

3. Search for **Focus** in the applications menu. Launch it and follow [First launch on desktop](#first-launch-on-desktop). For an existing Ubuntu installation, run the same command to upgrade it in place.

### Windows

![Windows download reference showing the ZIP, Focus.exe, and the resources and locales folders](docs/screenshots/windows-package.jpg)

1. Download the Windows x64 ZIP. In File Explorer, right-click it, choose **Extract All**, and open the extracted folder.
2. Run **Focus.exe**. Keep it in the extracted folder with `resources`, `locales`, and the other bundled files.
3. The current build is unsigned, so Windows may show a SmartScreen warning or block it under your device’s security policy. If your device allows it, open the copy you downloaded from this repository. Then follow [First launch on desktop](#first-launch-on-desktop).

### macOS

![macOS download reference showing the Apple silicon and Intel ZIPs and the extracted Focus.app](docs/screenshots/macos-package.jpg)

1. Choose **Apple menu → About This Mac**. Download the **Apple silicon** ZIP for an Apple M-series chip or the **Intel** ZIP if it lists an Intel processor. The bundles require macOS 13 or later.
2. Double-click the ZIP in Finder. Drag **Focus.app** into **Applications** and launch it from there.
3. The current Mac bundles are unsigned and unnotarized. If macOS blocks the app, check **System Settings → Privacy & Security** for **Open Anyway** after trying to launch it. Only approve a copy you obtained from this repository. Whether that option is available depends on your device’s policy.
4. Follow [First launch on desktop](#first-launch-on-desktop).

### First launch on desktop

The Ubuntu screenshot below shows the sign-in screen shared by the three desktop builds. Use **Create account** and verify your email to sync across devices, or choose **Continue offline**. A saved sign-in opens your focus room on the next launch.

![Focus desktop sign-in screen with sign-in, create account, password reset, and offline options](docs/screenshots/desktop-sign-in.jpg)

Choose **New task** to schedule your first task. Select **Start focus** to begin a round. The Android layout puts the same main views in the bottom bar.

<img src="docs/screenshots/android-focus-room.jpg" alt="Focus Android layout with the timer, a scheduled task, and bottom navigation" width="285">

## Contribute

1. Check [open issues](https://github.com/himanshu01052003/focus/issues) for similar work. When reporting a bug, include your platform, Focus version, and steps to reproduce it.
2. Fork the repository, clone your fork, and create a branch for your change.
3. Use Node.js 24 and npm to install dependencies, run the tests, and start the desktop app from source.

   ```bash
   npm ci
   npm test
   npx electron ./app
   ```

4. Reproduce the issue and verify your change on the affected platform. Start with **Continue offline** for local UI work. Use a test account and development project for [Firebase work](docs/firebase.md).
5. Open a pull request against `main` with a description of the change, test results, and screenshots for UI changes. Include platform-specific limitations you observed.

| Area | Location |
| --- | --- |
| Timer, tasks, shared UI, and sync client | [`app/ui/`](app/ui/) |
| Electron desktop bridge and integrations | [`app/`](app/) |
| Android native alarm and packaging | [`android/alarm/`](android/alarm/) |
| Desktop packaging and tests | [`desktop/`](desktop/) · [`test/`](test/) |

### Build packages

```bash
npm run build:linux
npm run build:windows
npm run build:mac
```

Android is rebuilt from the owner-supplied Focus 1.2.0 base APK. Set `FOCUS_ANDROID_TOOLS` to a directory containing Apktool 2.11.1, Android build tools 36.0.0, and the Android 36 platform JAR. See the [Android build script](android/alarm/build.sh) for the expected layout.

```bash
bash android/alarm/build.sh /path/to/focus-android-1.2.0.apk preview
```

For the Firebase edition, keep its signing material in a private directory and supply `FOCUS_ANDROID_FIREBASE_SIGNING_DIR`. Upgrading the original `io.focusroom.app` package requires its original signing key. Keep private credentials, APK signing keys, and exported user data out of commits.

See [Firebase setup and Appwrite migration](docs/firebase.md) for cloud configuration and the legacy migration procedure.

## License

Focus source code is available under the [MIT License](LICENSE). Bundled third-party components and fonts retain their own licenses.

## Release signatures

The v1.0.0 Windows and macOS downloads are unsigned. The Android APK is signed for the Firebase edition.

## Privacy

Use **Continue offline** to keep focus tasks and history local. Signing in sends account information to [Firebase Authentication](https://firebase.google.com/support/privacy) and syncs your Focus changes to Cloud Firestore under your account. Optional Todoist and webhook integrations send information only after you configure them. Todoist handles task imports and completion updates under its [privacy policy](https://www.todoist.com/privacy). A webhook receives focus event details, such as task names and session times, at the URL you supply. You can disconnect those integrations in Settings.
