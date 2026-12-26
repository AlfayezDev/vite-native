# Changelog

## 0.1.4 (2026-12-26)

- The docs only give numbers that anyone can reproduce with `pnpm bench`.

## 0.1.3 (2026-12-26)

- Tested with Expo Go on Android and iOS, and on Windows. CI follows the README in a new app on Windows, macOS and Linux, with npm, pnpm and Bun.
- `vite-native android` and `ios` work on Windows, and in projects where npm refuses to run because they ask for pnpm.
- The QR code has the address that phones reach, also with Docker or a VPN. `REACT_NATIVE_PACKAGER_HOSTNAME` replaces it.
- `vite-native dev` finds files imported through an alias with a query, such as `@/logo.svg?react`.
- `doctor` says that Uniwind is not supported yet.

## 0.1.2 (2026-12-25)

- `init` changes `expo start` and `expo run:*` in the scripts of `package.json` to `vite-native`, and lists the scripts that still use Metro. `doctor` lists them too.
- `webOnly` for `metro.config.js` stops Metro from bundling Android and iOS by accident, for example with `eas update`. `init` adds it to Expo apps.
- `init` adds `.vite-native/`, the folder of the caches, to `.gitignore`.
- In apps without Expo, `init` makes `react-native start` and `react-native bundle` use `vite-native`.
- `vite-native dev` prints a QR code for Expo apps, and has the keys `a` and `i` to open the app on Android and iOS, and `j` for React Native DevTools.
- `react-native vite-start` has the shortcuts of `vite-native dev`, and `vite-bundle` no longer ignores `--asset-catalog-dest`.
- `vite-native android` and `ios` use the dev server of the app if one is already running, instead of stopping because the port is in use.
- The dev server works in folders whose path has letters outside Latin-1, such as Arabic.
- `doctor` no longer says that `react-refresh` is missing in apps that Bun or pnpm installed.

## 0.1.1 (2026-12-25)

- An editor that is not installed no longer stops the dev server when you click a stack frame.
- `init` says so when it cannot add the plugin to `app.config.ts` itself, and stops at an `app.json` that is not valid JSON.
- A broken Expo config and missing React Native DevTools print a warning.
- The type `BabelEscapeHatch` is now called `BabelOptions`.
- Rewritten docs.

## 0.1.0 (2026-12-25)

First release, on npm as `@alfayez-dev/vite-native`.

- Dev server for Expo and React Native on iOS and Android, with Fast Refresh, error screens, source maps and React Native DevTools.
- Release bundles through Gradle and Xcode, with Hermes bytecode, composed source maps and Metro-compatible assets.
- `vite-native export` writes updates for `expo-updates`, for use with `eas update --skip-bundler`.
- Plugins from `vite.config` run on native code.
- Expo Router, Reanimated and Worklets, React Compiler, and custom Babel plugins.
