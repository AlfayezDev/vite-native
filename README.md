# vite-native

Vite 8 / Rolldown dev server, Rust Oxc React Fast Refresh, and Hermes bytecode bundler for **Expo** and **bare React Native** apps—zero Metro required.

## Highlights

- **Concurrent iOS & Android dev server (`:8081`)** powered by Vite 8's Environment API (`ios`, `android`) with sub-10ms incremental HMR.
- **Rust-first transforms via Oxc (`rolldown/experimental`)**: TypeScript, JSX, React Fast Refresh (`$RefreshReg$` / `$RefreshSig$`), `require.context`, `Platform.select` folding, and ES2018 async-generator lowering run in Rust; Babel is invoked selectively (and disk-cached) only for RN Flow files, `codegenNativeComponent`, Worklets/Reanimated, React Compiler, and Hermes loop block-scoping.
- **Full Expo & Bare RN compatibility**:
  - `InitializeCore` / `react-native/setup-env` prelude and pnpm-safe `expo/AppEntry` resolution
  - Expo Go & Expo Dev Client manifest protocol (`/`, `/manifest`, `/index.exp`, `multipart/mixed` & `application/expo+json`)
  - `expo-router` (`EXPO_ROUTER_APP_ROOT`, `EXPO_ROUTER_IMPORT_MODE`, static `require.context` with live route add/delete HMR)
  - React Native DevTools / Hermes CDP via `@react-native/dev-middleware` + `WS /message` (native reload & DevMenu) + `POST /symbolicate`
  - `@1x`/`@2x`/`@3x`/`@4x` + `.ios`/`.android`/`.native` assets, Android `drawable-*`/`raw/` and iOS `assets/` release outputs
- **Three integration surfaces**: Expo Config Plugin (`vite-native/expo`), Vite 8 Plugin (`vite-native/vite`, shared-port or dual-port sidecar alongside web Vite), and CLI / bare RN CLI (`vite-native`).
- **End-to-end strict TypeScript (`vite-native/protocol`)**: Shared wire contracts and runtime validators across dev server, CLI, Expo manifest middleware, and device HMR client—verified against consumer `tsc --noEmit` under both `Bundler` and `Node16` module resolution with zero `any` or `as never` casts.
- **Framework-extensible (`NativeFrameworkAdapter`)**: React Native + Expo out of the box, with a clean adapter seam for alternative renderers (e.g. `expo-svelte`).

## Install

```bash
pnpm add -D vite-native vite
```

## 1. Expo Config Plugin (`app.json` / `app.config.ts`)

Wires Android Gradle (`BundleHermesCTask`) and iOS Xcode (`ios/.xcode.env.local`) release builds to `vite-native bundle` without touching `MainActivity`, `MainApplication`, `AppDelegate`, or `Podfile`.

```json
{
  "expo": {
    "plugins": ["vite-native"]
  }
}
```

Then prebuild and run:

```bash
npx expo prebuild
npx vite-native dev        # starts :8081 dev server (Expo Go, Expo Dev Client & bare RN)
npx vite-native android    # starts dev server + expo run:android
npx vite-native ios        # starts dev server + expo run:ios
```

## 2. Vite 8 Plugin (`vite.config.ts`)

Run Web (`:5173`) and Native (`:8081`) simultaneously from **one** `vite dev` process sharing one watcher, `resolve.alias`, and `define`:

```ts
import { defineConfig } from "vite";
import { viteNative } from "vite-native/vite";

export default defineConfig({
  plugins: [
    viteNative({
      // port: 8081 (default sidecar when Vite runs on 5173, or "shared" to mount on Vite's own port)
      // worklets: "auto",
      // reactCompiler: "auto",
      // assetExtensions: [".db", ".wasm"],
    }),
  ],
});
```

## 3. Bare React Native

Wire Android Gradle & iOS Xcode automatically and verify setup:

```bash
npx vite-native init
npx vite-native doctor
npx vite-native dev
```

Or run via React Native Community CLI (`react-native.config.js` is exported automatically):

```bash
npx react-native vite-start
npx react-native vite-bundle --platform ios --dev false --bundle-output ios/main.jsbundle
```

## CLI Commands

- `vite-native dev [--port 8081] [--reset-cache]` — Start Vite 8 native dev server (`[r]` reload, `[d]` DevMenu, `[c]` clear, `[q]` quit)
- `vite-native bundle ...` — Drop-in React Native Gradle / Xcode bundle hook
- `vite-native build --platform android|ios [--report] [--keep-js]` — Standalone Hermes `.hbc` release build
- `vite-native android` / `vite-native ios` — Start dev server + launch Expo or React Native CLI
- `vite-native init [--vite-config]` — Wire `app.json`, `android/app/build.gradle`, and `ios/.xcode.env.local`
- `vite-native doctor` — Check Vite 8, React Native, `hermesc`, entry resolution, and `metro.config.*` migration hints

## Known Boundaries

- **`eas update` / `expo export`**: Local & EAS native builds (`expo prebuild` + Gradle/Xcode) use `vite-native` automatically. `expo export` / `eas update` currently invokes Metro internally; custom OTA pipelines can emit `.hbc` + `manifest.json` directly via `vite-native build`.
- **Custom Metro transformers**: Replace `react-native-svg-transformer` or NativeWind Metro wrappers with their Vite plugin equivalents in `vite.config.ts` (`vite-native doctor` detects these automatically).
