# vite-native

Vite 8 / Rolldown dev server, Rust Oxc React Fast Refresh, and Hermes bytecode bundler for **Expo** and **bare React Native** apps—zero Metro required.

## Measured vs. Metro (React Native 0.89 · Expo 59 · 404 User Modules)

| Metric | Metro | `vite-native` | Difference |
|---|---:|---:|---|
| Fast Refresh, leaf component (p50) | 172 ms | 11 ms | **15.6× faster** |
| Dev server, warm start + first bundle | 918 ms | 102 ms | **9.0× faster** |
| Dev server, cold start + first bundle | 3,362 ms | 1,412 ms | **2.4× faster** |
| Release JS bundle, cold | 4,088 ms | 1,145 ms | **3.6× faster** |
| Release JS bundle, warm (p50) | 700 ms | 445 ms | **1.6× faster** |
| Release JS size (minified) | 1,025 KB | 769 KB | -25.0% |
| Release `.hbc` size | 1,237 KB | 1,230 KB | -0.6% |

**On a 4,600-module production app** with React Compiler on (Expo's default template), a cold release build took 10.9 s against Metro's 22.1 s, and the `.hbc` was 19% smaller. A repeat build is slower than Metro's: 3.2 s against 2.4 s.

*Measured via `pnpm bench` on Linux (Ryzen 7 7800X3D, Node v26.14.0). Both bundlers include identical RN + Expo streams polyfills and invoke the same `hermesc -O` compiler. See [`docs/performance.md`](./docs/performance.md) for the full methodology, starter & medium tiers, and tradeoffs.*

## Install

```bash
pnpm add -D @alfayez-dev/vite-native vite
```

> The npm package called `vite-native` is a different project. Install `@alfayez-dev/vite-native` before you run `npx vite-native`, or npx downloads that other package.

## Pick Your Setup

### 1. Expo (Expo Go, Dev Client & EAS Build)

Add `"@alfayez-dev/vite-native"` to `app.json` or `app.config.ts`:

```json
{
  "expo": {
    "plugins": ["@alfayez-dev/vite-native"]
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
import { viteNative } from "@alfayez-dev/vite-native/vite";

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
