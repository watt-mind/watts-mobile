# Push notifications

The server sends every push through Expo's push service (`server/utils/expo-push.ts` in the coach repo). Expo passes it to Apple (APNs) or Google (FCM). Android needs a Firebase project for that; without it the app can't get a push token, and no error shows up in the app.

## Android: what has to exist

| What | Where it goes | Secret |
|------|---------------|--------|
| `google-services.json` for `com.coachwatts.app` | `credentials/android/google-services.json` (gitignored), or a path in `GOOGLE_SERVICES_JSON` | No, but this public repo doesn't carry it |
| Service account key for FCM V1 (JSON) | Expo dashboard, project credentials | **Yes** |

### Set up Firebase (once)

1. In the [Firebase console](https://console.firebase.google.com), add Firebase to the existing Google Cloud project `coach-watts`. Google Analytics isn't needed.
2. Add an Android app with the package name `com.coachwatts.app`. Download `google-services.json` to `credentials/android/`. Skip the other steps of the wizard: the Expo config does them.
3. Under **Project settings → Service accounts**, choose **Generate new private key**.
4. In the [Expo dashboard](https://expo.dev/accounts/hdkillers-team/projects/coach-watts-app/credentials), open Android → `com.coachwatts.app` → **FCM V1 service account key**, and upload that key. Then delete the downloaded file, or keep it in the password manager.

If the API key in `google-services.json` is restricted, it must allow the FCM Registration API and the Firebase Installations API.

### Build

`app.config.ts` picks the file up. It takes effect with `expo prebuild -p android` and a new binary. `pnpm release:android:internal` stops when the file is missing or belongs to another package; `--allow-no-push` builds anyway.

## Test

1. Install the build on an Android phone with Google Play services, sign in, and allow notifications.
2. The device is now in the server's `MobilePushDevice` table with platform `android`.
3. Trigger a push: complete a sync or ask for a new recommendation. Or send one from [expo.dev/notifications](https://expo.dev/notifications) to the token.
4. Check that it arrives with the app open, in the background, and closed, and that a tap opens the right screen.

If there is no token, look for `Failed to acquire Expo push token` in `adb logcat`. If there is a token but no push, the server log has `Expo push ticket error`; `InvalidCredentials` means the key in the Expo dashboard is missing or belongs to another Firebase project.
