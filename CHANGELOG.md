# Changelog

## 0.1.0 (2026-12-25)

First release, on npm as `@alfayez-dev/vite-native`.

- Dev server for Expo and React Native on iOS and Android, with Fast Refresh, error screens, source maps and React Native DevTools.
- Release bundles through Gradle and Xcode, with Hermes bytecode, composed source maps and Metro-compatible assets.
- `vite-native export` writes updates for `expo-updates`, for use with `eas update --skip-bundler`.
- Plugins from `vite.config` run on native code.
- Expo Router, Reanimated and Worklets, React Compiler, and custom Babel plugins.
