# Router Manager

A free-first Android and iOS companion app for opening your own router's local administration interface.

## Version 1.0

- Opens the router administration page inside the app.
- Uses `http://192.168.8.1` as the initial address.
- Lets the user change and save a private/local router address.
- Provides refresh and Android back navigation.
- Restricts in-app browser navigation to private or local hosts.

## Important limitations

The app does not bypass router authentication, reveal Wi-Fi passwords, or access networks without authorization. Sign in with the administrator credentials for a router you own or are authorized to manage.

Connected-device lists and Wi-Fi configuration depend on the router's own admin interface or documented local API. The app will not display fabricated router data.

## Build an Android APK

1. Open the repository's **Actions** tab.
2. Select **Build Router Manager APK**.
3. Choose **Run workflow** on the `main` branch.
4. When the run completes, open it and download `Router-Manager-debug-APK` from **Artifacts**.

The GitHub Actions workflow uses a GitHub-hosted runner and uploads a debug APK artifact.

## Development

The project uses Expo SDK 58 with React Native 0.88. The build workflow installs native WebView and AsyncStorage packages using Expo's compatibility-aware installer.

## Privacy

The configured router address is stored locally on the device. Do not commit router passwords, Wi-Fi credentials, API tokens, private certificates, or router configuration exports to this public repository.
