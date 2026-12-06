# Router Manager

A free-first Android app for opening and managing routers on a user's own local network.

## Version 2.1 — Universal Router + VPN Panel

- Save multiple router profiles on one phone.
- Give each router a friendly name, brand/model label and private local admin address.
- Store a separate fingerprint-protected username/password for each router.
- Migrate the existing V1.1 router address and biometric login into the first profile.
- Open the selected router's local VPN management panel from the same profile, using its own optional local address and port.
- For the Dialog Home Broadband profile at `192.168.8.1`, the known panel shortcut is `http://192.168.8.1:90/`.
- Use the in-app browser with refresh, zoom, full-screen mode and a switch between Router Admin and VPN Panel.

## VPN panel behaviour

The VPN panel is an existing local web interface served by the router/panel installation. Router Manager opens that interface inside its browser; the controls shown by that panel (for example server status, stop/restart/ping and profile import/activate/delete) remain the panel's own controls. This version does not claim to implement a separate native VPN API.

The VPN panel address is optional and is stored as part of the router profile. It must use the same private/local router host as that profile, while a different port such as `:90` is allowed. Router Admin credentials are never auto-filled on the VPN panel; biometric login fill is available only on the saved Router Admin origin.

VPN server profile links/configuration strings such as VLESS, VMess or Trojan may contain access secrets. Do not post them publicly or commit them to this public GitHub repository. Only import profiles that you own or are authorized to use.

## Biometric login security

Router usernames and passwords are stored separately for each profile using Android Keystore-backed Expo SecureStore with biometric authentication required. The fingerprint unlocks saved credentials and fills the matching router login form; the user reviews the fields and presses Login. It does not bypass router authentication or create a WebAuthn passkey where the router does not support one.

## Universal router support

The generic browser supports private IPv4 router addresses and local hostnames ending in `.local`. Examples include `192.168.0.1`, `192.168.1.1`, `192.168.8.1`, `10.0.0.1` and `172.16.0.1`.

Universal login does not mean every vendor's advanced controls are identical. Native Wi-Fi configuration, connected-device lists, traffic counters and reboot depend on the router model, firmware, admin interface and documented local API. Those integrations must be verified per model before they are enabled.

## Build an Android APK

1. Open the repository's **Actions** tab.
2. Select **Build Router Manager Universal APK**.
3. Choose **Run workflow** on the `main` branch, or let a relevant push trigger a build.
4. Download `Router-Manager-V2.1-Universal-VPN-Panel-APK` from the completed run's **Artifacts** section.

The workflow creates a standalone release APK with its JavaScript bundle embedded and verifies its signature before upload.

## Privacy

Router profile names, brands and local addresses are stored on this device. Router logins are kept separately in SecureStore and are gated by device biometrics. Do not commit router passwords, Wi-Fi credentials, VPN profile links/configuration strings, API tokens, private certificates or router configuration exports to this public repository.

Only access routers and VPN services you own or are authorized to manage.
