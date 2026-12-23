# Focus

Focus is a local-first Pomodoro timer for Android, Ubuntu, Windows, and macOS. It supports daily tasks, date-based planning, paused-round recovery, and focus history. The Android alarm uses the system alarm receiver to play the selected ringtone with the screen locked.

## Firebase

Register a Web app under project `focus-9a1c3`. Enable Email/Password in Firebase Authentication and create the default Cloud Firestore database. Deploy `firestore.rules` and `firestore.indexes.json` before distributing a configured build. The rules give each verified user access to their own change history.

Put the Web app's configuration JSON in `local-firebase-config.json`, then run:

```sh
node scripts/configure.mjs local-firebase-config.json
npm ci
npm test
```

`projectId` and `apiKey` are client settings. Keep service accounts, signing keys, migration credentials, and exported user data outside the repository. The login implementation uses email and password with email verification and password reset through Firebase Authentication.

## Moving existing accounts and history

1. Have existing users sync the old Focus app with Appwrite before the cutover. Keep the old Android app installed until users have verified their tasks and history in the new app.
2. Bind the read-only source credential as `FOCUS_APPWRITE_API_KEY` with `users.read` and `rows.read`. Use Google Application Default Credentials for authorized Firebase Auth and Firestore writes on `focus-9a1c3`.
3. Run `npm run migrate` for a read-only inventory and conflict check. Resolve any account identity conflicts before moving data.
4. Run `npm run migrate -- --apply` during the cutover before users sync from Firebase. The importer keeps Appwrite user IDs, preserves journal order, and verifies matching rows on retry. Appwrite remains available as the source backup.
5. Existing users can use **Set or reset password** with their original email. Each user's cloud history appears after signing in and syncing. Data that existed solely in the old Android app must sync from there first.

## Builds

```sh
npm run build:linux
npm run build:windows
npm run build:mac
```

The Windows build produces an x64 ZIP. Extract it and run `Focus.exe`. The macOS build produces Apple silicon and Intel ZIPs. Apple Developer signing and notarization are needed for standard Gatekeeper distribution.

Android is rebuilt from the owner-supplied Focus 1.2.0 APK. Configure `FOCUS_ANDROID_TOOLS` to a tooling directory with `apktool.jar` (2.11.1), `android-16` (Android build tools 36.0.0), and `platform/android-36/android.jar`.

```sh
bash android/alarm/build.sh /path/to/focus-android-1.2.0.apk preview
```

The side-by-side package uses `io.focusroom.firebase`. Set `FOCUS_ANDROID_FIREBASE_SIGNING_DIR` to a private directory for that package's keystore. An in-place upgrade to `io.focusroom.app` requires the original release keystore. For an `upgrade` build, set `FOCUS_SIGNING_KEYSTORE`, `FOCUS_SIGNING_PASSWORD_FILE` and, if needed, `FOCUS_SIGNING_ALIAS`. The build checks that the new APK certificate matches the old one before delivering it.

## License

Focus source code is available under the [MIT License](LICENSE). Bundled third-party components and fonts retain their own licenses.

## Release signatures

The v1.0.0 Windows and macOS downloads are unsigned. The Android APK is signed for the Firebase edition.

## Privacy

Use **Continue offline** to keep focus tasks and history local. Signing in sends account information to [Firebase Authentication](https://firebase.google.com/support/privacy) and syncs your Focus changes to Cloud Firestore under your account. Optional Todoist and webhook integrations send information only after you configure them. Todoist handles task imports and completion updates under its [privacy policy](https://www.todoist.com/privacy). A webhook receives focus event details, such as task names and session times, at the URL you supply. You can disconnect those integrations in Settings.
