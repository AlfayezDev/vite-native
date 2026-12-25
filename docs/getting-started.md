# Getting Started

`vite-native` requires **Node 22+**, **Vite 8+**, and **React Native 0.84+** (Expo SDK 56+). It ships zero native C++/Kotlin/Swift code—it is a pure JavaScript/TypeScript devDependency that plugs into React Native's existing Gradle, Xcode, and `:8081` packager hooks.

```bash
pnpm add -D @alfayez-dev/vite-native vite
```

> The npm package called `vite-native` is a different project. Install `@alfayez-dev/vite-native` before you run `npx vite-native`, or npx downloads that other package.

Older React Native versions are refused with an error: their Hermes cannot run classes or private fields, which `vite-native` leaves in the output. `npx vite-native doctor` checks the versions of an app.

> Make sure `@babel/core` is installed (already present in Expo projects and standard React Native templates) so selective Babel transforms can strip Flow from `node_modules/react-native` and run RN codegen.

---

## 1. Expo Projects

### Configure the Expo Config Plugin

Add `"@alfayez-dev/vite-native"` to `plugins` in `app.json` or `app.config.ts`:

```json
{
  "expo": {
    "plugins": ["@alfayez-dev/vite-native"]
  }
}
```

Or with options in `app.config.ts`:

```ts
import type { ExpoConfig } from "expo/config";

export default (): ExpoConfig => ({
  name: "MyApp",
  slug: "my-app",
  plugins: [["@alfayez-dev/vite-native", { enabled: true }]],
});
```

### What `expo prebuild` Changes

When you run `npx expo prebuild` (locally or during **EAS Build**), `vite-native/expo` applies two surgical, idempotent edits:

1. **`android/app/build.gradle`**: Sets `cliFile` (resolved via `require.resolve('@alfayez-dev/vite-native/package.json')`) and `bundleCommand = "bundle"` at the end of `react { ... }`, preloads a hook into `nodeExecutableAndArgs` so `expo-updates` lists assets without Metro, and disables stale Metro input caching on `BundleHermesCTask`.
2. **`ios/.xcode.env.local`**: Exports `CLI_PATH` and `BUNDLE_COMMAND="bundle"` so Xcode's `react-native-xcode.sh` invokes `vite-native bundle`, and adds the same hook to `NODE_OPTIONS`.

It **never** edits `MainApplication.kt`, `MainActivity.kt`, `AppDelegate.swift`, `Podfile`, `settings.gradle`, or autolinking—so every Expo module, New Architecture Fabric view, and `expo-dev-client` works unmodified.

### Run Development & Builds

```bash
# Start the :8081 Vite 8 dev server (serves Expo Go, Expo Dev Client & bare RN concurrently)
npx vite-native dev

# Build + launch Android or iOS with the Vite dev server attached
npx vite-native android
npx vite-native ios

# Verify environment & detect Metro-only config in metro.config.*
npx vite-native doctor
```

**Connecting Expo Go or Expo Dev Client:**
- `vite-native dev` prints both `http://localhost:8081` and your LAN `exp://<lan-ip>:8081` URL.
- Open that URL in Expo Go or Expo Dev Client—`vite-native` serves the Expo Updates manifest (`expo-protocol-version: 0`, negotiating `multipart/mixed`, `application/expo+json`, or `application/json`) and streams the dev bundle directly from Vite 8.

---

## 2. Bare React Native Projects

For projects without Expo (`react-native init`), run `init` to wire Android Gradle and iOS Xcode automatically:

```bash
npx vite-native init          # patches android/app/build.gradle and ios/.xcode.env.local
npx vite-native init --vite-config  # also scaffolds a starter vite.config.ts
npx vite-native doctor
```

Then start development:

```bash
npx vite-native dev
# or launch directly
npx vite-native android
npx vite-native ios
```

### Using React Native Community CLI

`vite-native` ships `react-native.config.js`, which registers `vite-start` and `vite-bundle` automatically with `@react-native-community/cli`:

```bash
npx react-native vite-start --port 8081
npx react-native vite-bundle \
  --platform ios \
  --dev false \
  --bundle-output ios/main.jsbundle \
  --assets-dest ios
```

### Manual Native Build Wiring (Optional)

If you prefer patching Gradle/Xcode by hand instead of running `vite-native init`:

- **Android (`android/app/build.gradle`, inside `react { ... }`):**
  ```groovy
  cliFile = new File(new File(["node", "--print", "require.resolve('@alfayez-dev/vite-native/package.json')"].execute(null, rootDir).text.trim()).getParentFile(), "dist/node/cli.js")
  bundleCommand = "bundle"
  ```
- **iOS (`ios/.xcode.env.local`):**
  ```bash
  export CLI_PATH="$("$NODE_BINARY" --print "require('path').join(require('path').dirname(require.resolve('@alfayez-dev/vite-native/package.json')), 'dist/node/cli.js')")"
  export BUNDLE_COMMAND="bundle"
  ```

> Both Gradle (`BundleHermesCTask`) and Xcode (`react-native-xcode.sh`) expect the bundler to emit plain JS to `--bundle-output` and run their own version-matched `hermesc` afterward. `vite-native bundle` matches that contract automatically unless `--bytecode` or a `.hbc` output path is explicitly passed.

---

## 3. Universal Web + Native (`vite.config.ts`)

If your repo shares code between Web and React Native, mount `viteNative()` directly inside `vite.config.ts`:

```ts
import { defineConfig } from "vite";
import { viteNative } from "@alfayez-dev/vite-native/vite";

export default defineConfig({
  resolve: {
    alias: {
      "@": "/src",
    },
  },
  plugins: [
    viteNative({
      // Default: opens a :8081 sidecar listener sharing this ViteDevServer's
      // watcher, aliases, and defines while Web stays on :5173.
      port: 8081,
    }),
  ],
});
```

### Dual-Port Sidecar vs. Shared-Port Mode

| Mode | Configuration | Behavior |
|---|---|---|
| **Dual-port sidecar (default)** | `viteNative({ port: 8081 })` with Vite on `:5173` | Web is served on `:5173` and React Native / Expo on `:8081` from **one** `vite dev` process sharing one watcher, `resolve.alias`, and `define`. |
| **Shared port** | `viteNative({ port: "shared" })` (or `server.port: 8081`) | Both Web and Native run on the same port. Browser `GET /` (`Accept: text/html`) goes to your web SPA; Expo `GET /` (`expo-platform: ios\|android` or `Accept: application/expo+json` / `multipart/mixed`) receives the Expo manifest. |

`vite-native bundle` (called by Gradle/Xcode) automatically reads `vite.config.*` and inherits your `resolve.alias`, `define`, and `viteNative(...)` options—no duplicate native config file required.
