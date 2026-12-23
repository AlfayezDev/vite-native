# vite-native

Vite 8 / Rolldown dev server, Rust Oxc React Fast Refresh, and Hermes bytecode bundler for **Expo** and **bare React Native** apps—zero Metro required.

## Measured vs. Metro (React Native 0.89 · Expo 59 · 404 User Modules)

| Metric | Metro | `vite-native` | Difference |
|---|---:|---:|---|
| Fast Refresh, leaf component (p50) | 186 ms | 14 ms | **13.3× faster** |
| Dev server, warm start + first bundle | 923 ms | 121 ms | **7.6× faster** |
| Dev server, cold start + first bundle | 3,696 ms | 2,376 ms | **1.6× faster** |
| Release JS bundle, cold | 4,573 ms | 1,777 ms | **2.6× faster** |
| Release JS bundle, warm (p50) | | | about the same |
| Release JS size (minified) | 1,025 KB | 809 KB | -21.1% |
| Release `.hbc` size | 1,237 KB | 1,282 KB | +3.6% |

**With React Compiler on** (Expo's default template), release builds lose the speed advantage: on a 4,600-module production app, a cold build took 40 s against Metro's 39 s, a warm one 6.3 s against 2.9 s, and the `.hbc` was 12.6% smaller.

*Measured via `pnpm bench` on Linux (Ryzen 7 7800X3D, Node v26.14.0). Both bundlers include identical RN + Expo streams polyfills and invoke the same `hermesc -O` compiler. See [`docs/performance.md`](./docs/performance.md) for the full methodology, starter & medium tiers, and tradeoffs.*

## Install

```bash
pnpm add -D vite-native vite
```

## Pick Your Setup

### 1. Expo (Expo Go, Dev Client & EAS Build)

Add `"vite-native"` to `app.json` or `app.config.ts`:

```json
{
  "expo": {
    "plugins": ["vite-native"]
  }
}
```

```bash
npx expo prebuild
npx vite-native dev      # :8081 dev server (Expo Go, Dev Client & bare RN)
npx vite-native android  # starts Vite dev server + expo run:android
npx vite-native ios      # starts Vite dev server + expo run:ios
```

### 2. Universal Web + Native (`vite.config.ts`)

Serve Web (`:5173`) and Native (`:8081`) from **one** `vite dev` process sharing one file watcher, `resolve.alias`, `define`, and `.env`:

```ts
import { defineConfig } from "vite";
import { viteNative } from "vite-native/vite";

export default defineConfig({
  plugins: [viteNative()],
});
```

### 3. Bare React Native

```bash
npx vite-native init     # patches android/app/build.gradle & ios/.xcode.env.local
npx vite-native doctor   # checks Vite 8, RN, hermesc, entry & Metro migration hints
npx vite-native dev
```

Bare React Native CLI commands are also exported via `react-native.config.js` (`npx react-native vite-start` / `npx react-native vite-bundle`).

## Documentation

- **[Getting Started](./docs/getting-started.md)** — Complete setup for Expo, bare React Native, and universal Web + Native apps.
- **[Guides & Metro Migration](./docs/guides.md)** — `expo-router`, Reanimated/Worklets, React Compiler, assets, monorepos/pnpm, debugging, and `metro.config.js` → `vite.config.ts` migration table.
- **[Performance vs. Metro](./docs/performance.md)** — Stage-by-stage architectural breakdown, reproducible benchmark suite (`pnpm bench`), bundle-size analysis, and honest tradeoffs.
- **[API, CLI & Protocol Reference](./docs/reference.md)** — All plugin options, CLI commands, `vite-native/protocol` wire schemas, and custom `NativeFrameworkAdapter` guide.
