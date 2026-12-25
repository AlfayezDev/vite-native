# Changelog

## 0.1.2 (2026-12-25)

- `init` changes `expo start` and `expo run:*` in the scripts of `package.json` to `vite-native`, and lists the scripts that still use Metro. `doctor` lists them too.
- `webOnly` for `metro.config.js` stops Metro from bundling Android and iOS by accident, for example with `eas update`. `init` adds it to Expo apps.
- In apps without Expo, `init` makes `react-native start` and `react-native bundle` use `vite-native`.
- `react-native vite-start` has the shortcuts of `vite-native dev`, and `vite-bundle` no longer ignores `--asset-catalog-dest`.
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
