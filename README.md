# Router Manager

A free-first Android companion app for opening and managing your own router's local administration interface.

## Version 1.1

- Opens the router administration page inside the app.
- Uses `http://192.168.8.1` as the initial address.
- Lets the user change and save a private/local router address.
- Provides browser refresh, full-screen mode, and zoom controls.
- Can store router username/password in device-secure storage protected by biometric authentication.
- After fingerprint/face unlock, fills the router login form; the user reviews the fields and taps the router's Login button.

## Biometric login: how it works

The fingerprint does **not** replace the router's own authentication and is not a WebAuthn passkey unless the router itself supports that standard. The biometric prompt unlocks credentials stored locally by Android Keystore-backed Expo SecureStore. The app then fills the local router login form.

Credentials are never sent to GitHub, a cloud service, or an external server. Do not save credentials on a shared or untrusted phone. If device biometrics are changed, Android may invalidate the protected credential; save the login again.

The app deliberately does not auto-submit the router login form. Check the filled username/password and press Login on the router page yourself.

## Supported router behaviour

The app does not bypass router authentication or discover passwords. Sign in only to a router you own or are authorized to manage.

Connected-device lists, Wi-Fi settings and other management functions depend on the router's own admin page or documented local API. The app does not fabricate router data.

## Build an Android APK

1. Open the repository's **Actions** tab.
2. Select **Build Router Manager APK**.
3. Choose **Run workflow** on the `main` branch.
4. When the run completes, open it and download `Router-Manager-Standalone-APK` from **Artifacts**.

The workflow creates a standalone release APK with the JavaScript bundle embedded and verifies the APK signature before uploading the artifact.

## Development

The project uses Expo SDK 58 and React Native 0.88. Native packages are installed with Expo's compatibility-aware installer in the build workflow.

## Privacy

The router address is stored locally. Router credentials are kept in SecureStore with biometric authentication required. Do not commit router passwords, Wi-Fi credentials, API tokens, private certificates, or router configuration exports to this public repository.
