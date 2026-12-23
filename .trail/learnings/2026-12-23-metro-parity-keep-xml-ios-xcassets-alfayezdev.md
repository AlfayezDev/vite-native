---
title: "Metro parity: keep.xml, iOS xcassets, Sentry debugId, OTA export, scope-safe Platform folding & Web+Native isolation"
author: AlfayezDev
date: 2026-12-23
branch: master
id: l-45b340d3
scope: repo
status: active
src: agent
touches:
  - "src/core/assets.ts#writeReleaseAssets"
  - "src/core/hermes.ts#buildNativeBundle"
  - "src/cli/export.ts#exportNativeUpdate"
  - "src/react-native/babel-compat.ts#foldPlatformSelect"
  - "src/core/dev-bundle.ts#NativeDevBundler"
---

## Decided
- `src/core/assets.ts`: emit Android `raw/keep.xml` (`tools:keep`) for R8 `shrinkResources`, implement iOS `--asset-catalog-dest` (`RNAssets.xcassets/*.imageset/Contents.json`) + `filterPlatformAssetScales("ios")` `[1, 2, 3]`, and add `createExpoUpdatesEmbeddedManifest`.
- `src/core/hermes.ts`: inject deterministic TC39/Sentry `_sentryDebugIds` via a fixed-width UUID placeholder in `banner` (zero sourcemap line shift) + `"debugId"` in `.map`/`.hbc.map`; stub `metro-runtime` `HMRClient` in prod; define `import.meta.url` as `globalThis.__ExpoImportMetaRegistry.url` with a configurable fallback object so Expo's `installGlobal` upgrades it identically to `babel-preset-expo`.
- `src/react-native/babel-compat.ts` & `src/core/rn-imports.ts`: scope-safe `Platform.select`/`Platform.OS` folding (verified RN imports only, never shadowed locals) and cached per-root RN subpath existence validation.
- `src/core/resolve.ts` & `src/core/dev-bundle.ts`: resolve `react-native` directly before top-level web `react-native-web` aliases, filter web-only plugins (`@vitejs/plugin-react*`, `react-refresh`, `@tailwindcss/vite`), supply a Rollup-compatible `PluginContext`, and prune stale `importers` on HMR.
- `src/cli/export.ts`: add `vite-native export` emitting Expo Updates OTA `metadata.json` (`version: 0`, `bundler: "metro"`), `_expo/static/js/{android,ios}/index-<md5>.hbc`, hashed `assets/<md5>`, `assetmap.json`, and optional `app.manifest`.

## Tried and ruled out
- Putting ternary `(globalThis.__ExpoImportMetaRegistry ? ... : "")` in `define`: rejected by `esbuild.transform`; a configurable prelude fallback object works in both `esbuild` and Rolldown.
- Splicing `configResolved` aliases to isolate `react-native` from `react-native-web`: Vite builds `vite:alias` earlier; resolving `react-native` directly in `vite-native:resolve` before `pluginContainer.resolveId` isolates Web and Native cleanly.
