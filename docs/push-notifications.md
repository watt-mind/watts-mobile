# Push notifications

The server sends every push through Expo's push service (`server/utils/expo-push.ts` in the coach repo). Expo passes it to Apple (APNs) or Google (FCM). Android needs a Firebase project for that; without it the app can't get a push token, and no error shows up in the app.

## Android: what has to exist

| What | Where it goes | Secret |
|------|---------------|--------|
| `google-services.json` for `com.coachwatts.app` | `credentials/android/google-services.json` (gitignored), or a path in `GOOGLE_SERVICES_JSON` | No, but this public repo doesn't carry it |
| Service account key for FCM V1 (JSON) | Expo dashboard, project credentials | **Yes** |

### Set up Firebase (once)

1. In the [Firebase console](https://console.firebase.google.com), open the project `coach-watts-push` (created 2026-12-24, free Spark plan, separate from the Google Cloud project `coach-watts`). Google Analytics and Gemini are off; push doesn't need them.
2. The Android app `com.coachwatts.app` is registered there. Under **Project settings → General**, download `google-services.json` to `credentials/android/`. The Expo config does the other steps that Firebase lists.
3. Under **Project settings → Service accounts**, choose **Generate new private key**.
4. In the [Expo dashboard](https://expo.dev/accounts/hdkillers-team/projects/coach-watts-app/credentials), open Android → `com.coachwatts.app` → **FCM V1 service account key**, and upload that key. Then delete the downloaded file, or keep it in the password manager.

If the API key in `google-services.json` is restricted, it must allow the FCM Registration API and the Firebase Installations API.

### Build

`app.config.ts` picks the file up. It takes effect with `expo prebuild -p android` and a new binary. `pnpm release:android:internal` stops when the file is missing or belongs to another package; `--allow-no-push` builds anyway.

## iOS: what has to exist

One Apple push key (APNs, `.p8`) for the team, uploaded to Expo and assigned to `com.coachwatts.app`. Since 2027-01-02 that is the key "Coach Watts Push" (key ID `Q5C923LC33`, sandbox and production). The file is **secret**, Apple lets you download it only once, and a team can have only a few push keys, so don't revoke it without a replacement. A new key needs no new build.

To upload a key, run this in an up-to-date checkout after `pnpm install`. The Expo dashboard also asks for a distribution certificate, which push doesn't need.

```
npx eas-cli@latest credentials -p ios
```

Choose the `production` profile, skip the Apple sign-in, then **Push Notifications** → **Set up your project to use Push Notifications** → target `CoachWatts`. Answer "no" to generating a key and enter the file path, key ID and team ID.

## Test

1. Install the build on an Android phone with Google Play services, sign in, and allow notifications.
2. The device is now in the server's `MobilePushDevice` table with platform `android`.
3. Trigger a push: complete a sync or ask for a new recommendation. Or send one from [expo.dev/notifications](https://expo.dev/notifications) to the token.
4. Check that it arrives with the app open, in the background, and closed, and that a tap opens the right screen.

If there is no token, look for `Failed to acquire Expo push token` in `adb logcat`. If there is a token but no push, the server log has `Expo push ticket error`; `InvalidCredentials` means the key in Expo is missing (the message then names APNs or FCM), or on Android belongs to another Firebase project.
