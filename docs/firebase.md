# Firebase setup and Appwrite migration

## Firebase

The published apps use project `focus-9a1c3`. For a development Firebase deployment, register a Web app in a project you control. Enable Email/Password in Firebase Authentication and create the default Cloud Firestore database. Deploy `firestore.rules` and `firestore.indexes.json` before distributing a configured build. The rules give each verified user access to their own change history.

For a different project, update the Firestore project allowlists in `app/firebase-fetch.cjs` and `android/alarm/src/io/focusroom/app/FirebaseBridge.java` along with the client configuration. Put the Web app's configuration JSON in `local-firebase-config.json`, then run:

```sh
node scripts/configure.mjs local-firebase-config.json
npm ci
npm test
```

`projectId` and `apiKey` are client settings. Keep service accounts, signing keys, migration credentials, and exported user data outside the repository. Focus supports Firebase email and password with verification and password reset, and Google sign-in.

### Google sign-in

Enable **Google** under **Authentication → Sign-in method** and choose a project support email. Add **localhost** under **Authentication → Settings → Authorized domains**. Focus opens a short-lived page on the same device in the system browser and uses your project's default Firebase Auth domain for the Google popup. The app does not need a client secret or a deployed website.

Use **Continue with Google** to sign in or create an account. To keep an existing Focus profile, sign in with its original email first and choose **Settings → Cloud sync → Link Google account**.

### Account email templates

In **Authentication → Templates**, open **Email address verification** or **Password reset**, then select the pencil to edit. Firebase lets you customize the sender name, reply-to, and subject. The built-in password reset template also supports custom message text. Firebase controls the built-in verification message body. Keep `%LINK%` in the password reset message. To send fully custom verification messages, generate the Firebase action links from a trusted backend and send them through your own mail provider. [Firebase email template help](https://support.google.com/firebase/answer/7000714) · [Admin SDK email action links](https://firebase.google.com/docs/auth/admin/email-action-links)

## Moving existing accounts and history

1. Have existing users sync the old Focus app with Appwrite before the cutover. Keep the old Android app installed until users have verified their tasks and history in the new app.
2. Bind the read-only source credential as `FOCUS_APPWRITE_API_KEY` with `users.read` and `rows.read`. Use Google Application Default Credentials for authorized Firebase Auth and Firestore writes on `focus-9a1c3`.
3. Run `npm run migrate` for a read-only inventory and conflict check. Resolve any account identity conflicts before moving data.
4. Run `npm run migrate -- --apply` during the cutover before users sync from Firebase. The importer keeps Appwrite user IDs, preserves journal order, and verifies matching rows on retry. Appwrite remains available as the source backup.
5. Existing users can use **Set or reset password** with their original email. Each user's cloud history appears after signing in and syncing. Data that existed solely in the old Android app must sync from there first.

