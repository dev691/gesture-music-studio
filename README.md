# Gesture Music Studio

Cross-platform hand-gesture musical instrument powered by MediaPipe hand tracking, Tone.js Web Audio synthesis, and responsive web/PWA, Capacitor (iOS & Android), and Electron (macOS, Windows, Linux) packaging.

## Gesture & Touch Pad Controls

| Gesture / Axis | Musical Parameter | Behavior |
| :--- | :--- | :--- |
| **Hand Height** (or Touch Pad Y) | **Pitch** | Raises or lowers note frequency across the selected scale or continuous Theremin glide |
| **Hand Speed** (or Touch Pad velocity) | **Pace (BPM)** | Modulates arpeggio / pulse tempo |
| **Palm Openness** (or Touch Pad X) | **Tone (Hz)** | Sweeps low-pass filter cutoff from dark/warm to bright/open |
| **Finger Pinch** (or Touch Pad press) | **Play / Trigger** | Pinch thumb to index, middle, ring, or pinky finger to trigger and sustain notes |

### Synth Rack Options

- **Instrument Presets**: `Warm Pad`, `Electric Piano`, `Plucked Harp`, `Bass Lead`
- **Musical Scales**: `Minor Pentatonic`, `Major Pentatonic`, `Major (Ionian)`, `Dorian`, `Chromatic`
- **Pitch Mode**: `Quantized` (snaps to scale) or `Theremin Glide` (continuous portamento)
- **Pulse / Arpeggio**: Toggles rhythmic retriggering driven by hand speed
- **Camera Facing Mode**: Switch between front (`user`, mirrored) and rear (`environment`) cameras
- **Touch / Mouse Play Pad**: Built-in XY + velocity pad for camera-free play or desktop testing (supports touch, mouse, and keyboard `Space` + Arrow keys)

---

## Local Development

### Prerequisites

- **Node.js** 18+ and **npm** 9+
- A webcam (optional — the **Touch / Mouse Play Pad** works without a camera)

### Install & Run

```bash
npm install
npm run dev
```

Open the local Vite URL printed in the terminal (default `http://localhost:5173`).

> **Note on Camera Permissions**: Browsers require `https://` or `http://localhost` to grant `getUserMedia` camera access. When testing from a mobile device over your LAN IP, use HTTPS or a local tunnel.

### Typecheck & Tests

```bash
npm run typecheck
npm test
```

---

## Offline Production Build & PWA

### Build & Preview Locally

```bash
npm run build
npm run preview
```

This runs `tsc --noEmit` and outputs the production bundle to `dist/`, with relative base paths (`./`) for static hosting, Electron, and Capacitor.

### Installing as a PWA

- **Desktop (Chrome / Edge)**: Serve `dist/` over HTTPS (or `npm run preview` on `localhost`), then click **Install Gesture Music Studio** in the address bar.
- **iOS Safari**: Open the hosted HTTPS URL in Safari, tap **Share** → **Add to Home Screen**.
- **Android Chrome**: Open the hosted HTTPS URL in Chrome and tap **Install app** from the browser menu.

The service worker (`public/sw.js`) caches the app shell (`index.html`, `manifest.webmanifest`, `icon.svg`) as well as local MediaPipe WASM and `hand_landmarker.task` assets for offline use.

---

## Mobile Packaging (Capacitor — iOS & Android)

Configuration lives in [`capacitor.config.ts`](capacitor.config.ts) (`appId: com.gesturemusic.studio`, `webDir: dist`).

### Initial Setup

Install the native platform packages if not yet added:

```bash
npm install @capacitor/ios @capacitor/android
npx cap add ios
npx cap add android
```

### Build & Sync Web Assets

```bash
npm run cap:sync
```

### iOS Permissions & Build (macOS + Xcode)

1. Open the iOS project:
   ```bash
   npx cap open ios
   ```
2. In Xcode (`ios/App/App/Info.plist`), add the camera usage description so iOS permits webcam tracking:
   ```xml
   <key>NSCameraUsageDescription</key>
   <string>Gesture Music Studio uses the camera to track your hand movements and play music.</string>
   ```
3. Ensure `<video playsinline muted autoplay>` is supported (already configured in `index.html`) and run on a physical iOS device or simulator.

### Android Permissions & Build (Android Studio)

1. Open the Android project:
   ```bash
   npx cap open android
   ```
2. In `android/app/src/main/AndroidManifest.xml`, ensure camera permission is declared:
   ```xml
   <uses-permission android:name="android.permission.CAMERA" />
   ```
3. Build and run on your Android device via Android Studio.

---

## Desktop Packaging (Electron — macOS, Windows, Linux)

Desktop main and preload scripts live in [`electron/main.cjs`](electron/main.cjs) and [`electron/preload.cjs`](electron/preload.cjs). They load `dist/index.html` with `contextIsolation: true`, `sandbox: true`, and handle media/camera permission requests.

### Run Desktop App Locally

```bash
npm run electron:dev
```

### Package Desktop Distributable

- **Unpacked directory build (fast check)**:
  ```bash
  npm run electron:pack
  ```
- **Platform installers** (`dmg`/`zip` on macOS, `nsis`/`portable` on Windows, `AppImage`/`deb` on Linux):
  ```bash
  npm run build && npx electron-builder
  ```

Outputs are written to `release/` (configured in `package.json`).

> **macOS Camera Permission Note**: Packaged macOS builds require `NSCameraUsageDescription` in the app's `Info.plist` (or `build.mac.extendInfo` in `package.json`) when distributing outside development mode.

---

## Project Layout

```text
├── index.html                 # Mobile-first semantic studio shell
├── capacitor.config.ts        # Capacitor iOS/Android configuration
├── electron/
│   ├── main.cjs               # Electron BrowserWindow & media permissions
│   └── preload.cjs            # Context-isolated desktop bridge
├── public/
│   ├── icon.svg               # App & PWA vector icon
│   ├── manifest.webmanifest   # PWA manifest
│   └── sw.js                  # Offline-first service worker
└── src/
    ├── main.ts                # App bootstrap, event wiring, HUD loop, SW registration
    ├── styles.css             # Dark studio responsive CSS & safe-area insets
    ├── shared/contracts.ts    # Shared TypeScript interfaces
    ├── ui/
    │   ├── canvasOverlay.ts   # 21-landmark skeleton, pinch ring & HUD overlay
    │   └── touchPad.ts        # Multi-axis pointer/touch/keyboard fallback pad
    ├── vision/                # MediaPipe HandTracker & gesture extraction
    └── audio/                 # Tone.js SynthEngine
```
