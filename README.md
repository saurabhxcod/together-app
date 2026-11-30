# Together — couples digital wellbeing app

Private two-person app: shared app-time limits, owner-approved OTP unlocks, live
location with a 50 m geofence, and tamper/offline alerts. Android APK + Node backend.

## What you got
- `dist/Together.apk` — signed, installable Android app (JS bundled, no Metro needed).
- `backend/` — Node/Express server (pairing, OTP, usage sync, geofence, alerts).
- `app/` — React Native source + Kotlin native modules.

## 1. Run the backend (both phones talk to this)
The phones must reach this machine over the network, so run it on a computer on the
same Wi-Fi (or a VPS).

```bash
cd backend
npm install
npm start
```

On start it prints the address to use, e.g. `http://192.168.1.20:4000`, and seeds
the two fixed accounts. Keep this running.

- Storage: a local JSON file by default (`backend/data/db.json`).
- To use **Firebase Firestore** instead (PRD collections), set before `npm start`:
  `export FIREBASE_SERVICE_ACCOUNT=/path/to/serviceAccount.json`

## 2. Install the APK
Copy `dist/Together.apk` to each Android phone and open it (allow "install from
unknown sources"). Saurabh's phone and Chumcha's phone.

## 3. Log in (credentials are pre-created)
| Who | Log in with | Password |
|-----|-------------|----------|
| Saurabh (admin / primary) | `Saurabh` | `17042026` |
| Chumcha (partner) | `Chumcha` | `17042026` |

On the login screen also set **Server address** to the URL the backend printed.
The two accounts are already paired — no invite code needed.

## 4. Grant permissions (Android asks; you control them)
Usage access, Accessibility (app blocking), Location (+ "Allow all the time"),
Device admin (anti-uninstall), and turn off battery optimization. The app has a
Permissions screen with a button for each.

## Fixed codes (no SMS/email — these are static, same for both)
- **Turn off location / pause protection:** `000000`
- **Delete account / allow uninstall:** `06072004`

## How the features map to your rules
- **App limits:** pick apps + daily limit (max 1h unlock). When a limit is hit the
  app is blocked. To unlock, Chumcha taps Unlock → a code appears on **Saurabh's**
  dashboard → he reads it to her → she enters it. Each unlock lasts up to 1 hour,
  is single-use, and expires in 5 min.
- **Live location:** both see each other on a live map (updates ~5 s).
- **50 m geofence:** if Chumcha leaves her set safe area by >50 m, Saurabh gets a
  notification **with her current coordinates + a Google Maps link** (and vice-versa).
- **Offline/tamper:** if a phone turns off data, goes airplane, powers off, or GPS
  is switched off, the other partner is notified (heartbeat stops / GPS-off event).
- **Anti-removal:** device admin makes uninstall require the `06072004` code first;
  turning location off requires `000000`. Both actions alert the partner.

## Honest platform limits (important)
- Stock Android **cannot fully, silently prevent** a determined user from disabling
  location or uninstalling without enterprise *Device Owner* (MDM) provisioning via
  USB/`adb`. What's implemented is the strongest a normally-installed app can do:
  password-gated in-app toggles, device-admin uninstall friction, and **detection +
  instant partner notification** when something is turned off.
- **iOS**: Apple's Screen Time (FamilyControls/ManagedSettings) needs a special
  Apple entitlement and a Mac/Xcode build + App Store/TestFlight. It can't be
  produced as a sideloadable file here. This delivery is Android.
- The backend uses plain HTTP on the LAN (the app permits cleartext). For internet
  use, put it behind HTTPS.

## Rebuild the APK
```bash
cd app/android
JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home \
ANDROID_HOME=/opt/homebrew/share/android-commandlinetools \
./gradlew :app:assembleRelease
```
Output: `app/android/app/build/outputs/apk/release/app-release.apk`.
Signing keystore: `app/android/app/together-release.keystore` (store/key pass `together123`).

Backend tests: `cd backend && npm test` (11 tests).
