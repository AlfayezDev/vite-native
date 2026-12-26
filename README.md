# vite-native

Bundle your Expo or React Native app with Vite instead of Metro. It replaces both the dev server and the release bundler, on Android and iOS. Your native code stays as it is.

| An app with 404 files | Metro | vite-native |
|---|---:|---:|
| Fast Refresh, from saving a file to sending the update | 172 ms | 11 ms |
| Dev server and first bundle, with a cache | 918 ms | 102 ms |
| Dev server and first bundle, without | 3.4 s | 1.4 s |
| Release bundle, without a cache | 4.1 s | 1.1 s |
| Release bundle, with a cache | 700 ms | 445 ms |
| Hermes bytecode | 1,237 KB | 1,230 KB |

Bigger apps look different. In a production app with 4,600 modules and React Compiler, a first release bundle took 10.9 s instead of 22.1 s, and the bytecode was 19% smaller. But Metro was faster at bundling it a second time, 2.4 s against 3.2 s. [Performance](./docs/performance.md) has all the numbers and how to measure your own.

## Install

You need Node 22, Vite 8 and React Native 0.84 (Expo 56), or later versions.

```bash
npm install --save-dev @alfayez-dev/vite-native vite
```

The package called just `vite-native` is somebody else's. Install this one first, because `npx vite-native` downloads the other one if it finds nothing in your app.

### Expo

With [Expo Go](https://expo.dev/go) on your phone, you need neither Android Studio nor Xcode:

```bash
npx vite-native init
npm start                 # scan the QR code
```

The phone has to be in the same network as the computer. For an app with native code that Expo Go does not have, build it yourself:

```bash
npx expo prebuild
npm run android           # or ios
```

`init` adds the plugin to `app.json` and changes your scripts from `expo` to `vite-native`. `npm start` starts only the dev server, for Expo Go or an app that is already installed. Expo's own commands still use Metro, which is [left for web](./docs/guides.md#keeping-metro-for-web).

### React Native without Expo

```bash
npx vite-native init      # edits build.gradle, .xcode.env.local and react-native.config.js
npx vite-native doctor    # checks versions and setup
npx vite-native android   # or ios
```

`react-native start` and `react-native bundle` then use `vite-native` too.

### With a web app

Add the plugin to `vite.config.ts`, and `vite dev` serves the web app on port 5173 and the native one on 8081:

```ts
import { defineConfig } from "vite";
import { viteNative } from "@alfayez-dev/vite-native/vite";

export default defineConfig({
  plugins: [viteNative()],
});
```

## What works

Expo Router, Reanimated and Worklets, React Compiler, React Native DevTools, source maps, Vite plugins and `expo-updates`. If something behaves differently than with Metro, that is a bug, unless it is one of the [known differences](./docs/guides.md#differences-from-metro). The tests bundle the same code with both and compare what it does.

NativeWind, Uniwind, DOM components (`"use dom"`) and `expo-widgets` do not work yet. `eas update` needs [one more command](./docs/guides.md#publishing-updates). EAS and physical iPhones have not been tested. If you try one, please [open an issue](https://github.com/AlfayezDev/vite-native/issues) with what you find.

## Documentation

- [Getting started](./docs/getting-started.md): setup, and what it changes in your project
- [Guides](./docs/guides.md): moving from Metro, Expo Router, Worklets, assets, monorepos, updates
- [Reference](./docs/reference.md): options, commands, and adapters for other frameworks
- [Performance](./docs/performance.md): measurements, and where Metro is faster
