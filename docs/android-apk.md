# Android APK

The web client is wrapped with Capacitor so you can install it directly as a
native Android APK (`com.desktopcontr.app`). Both hand tracking (MediaPipe
WASM + `hand_landmarker.task`) and the UI are bundled inside the APK, so it
works offline against a LAN signaling server or online against your Cloudflare
Worker.

## Build the APK

Prerequisites:
- Node.js >= 20
- Java 21 (JDK)
- Android SDK (`ANDROID_HOME` set, platform 34+ / build-tools 34+)

From the repo root:

```powershell
npm run build:apk
```

Output: `apps/web/release/Desktop-Control.apk`

Transfer `Desktop-Control.apk` to your phone and install it (allow "Install
unknown apps" if prompted). On the connect screen, tap **Server settings** and
enter your signaling URL (e.g. `wss://desktop-contr-signaling.<you>.workers.dev/ws`).

## Release-signed APK (optional)

Create `apps/web/android/keystore.properties` (never committed, gitignored):

```properties
storeFile=../../release.keystore
storePassword=your-store-password
keyAlias=desktopcontr
keyPassword=your-key-password
```

When `keystore.properties` exists, `npm run build:apk` automatically runs
`assembleRelease` instead of `assembleDebug`.
