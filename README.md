# Router Manager

A free-first Android app for opening and working with multiple local routers from one place.

## Version 2.0 — Universal Router Profiles

- Keep multiple router profiles on one phone.
- Give each router a name and its own local admin address.
- Switch the active router without re-entering its address.
- Store a separate router username/password for each profile using biometric-protected SecureStore.
- Migrates the previous V1.1 router address and saved credential reference into the first profile without putting credentials in profile metadata.
- Opens the selected router admin page inside the app.
- Includes browser back, refresh, zoom and full-screen controls.

## Multi-router credential security

Router names, addresses and profile identifiers are stored locally in AsyncStorage. Router usernames and passwords are kept separately in Android Keystore-backed SecureStore with biometric authentication required. Credential values are never stored in the profile JSON or committed to GitHub.

Fingerprint unlocks the saved credentials for the selected router. The router still performs its own authentication. The app fills the matching local login form but does not submit the login automatically.

If device biometrics are changed, Android may invalidate protected credentials; save the affected router login again. Do not save router passwords on a shared or untrusted phone.

## Universal router support

The generic profile and WebView flow supports private/local IPv4 router addresses and local hostnames ending in `.local`. This lets users add routers with different local admin addresses, provided the phone is connected to the corresponding network and the admin page is reachable.

Universal login does not mean every vendor's advanced controls are identical. Wi-Fi settings, connected-device lists, reboot and other management actions depend on each router's model, firmware, admin interface and documented local API. Vendor-specific adapters must be tested against each model before those native controls are enabled.

The app does not bypass router authentication, reveal unknown passwords or access networks without authorization.

## Build an Android APK

1. Open the repository's **Actions** tab.
2. Select **Build Router Manager Universal APK**.
3. Choose **Run workflow** on the `main` branch.
4. When complete, download `Router-Manager-V2-Universal-APK` from the run's **Artifacts** section.

The workflow creates a standalone release APK with the JavaScript bundle embedded and verifies its signature before upload.

## Privacy

Do not commit router usernames/passwords, Wi-Fi credentials, API tokens, private certificates or router configuration exports to this public repository.
