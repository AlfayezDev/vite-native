---
id: l-e8eb750a
title: Bind module-scoped require in release IIFE and add V8 binary + dirMtimes Dev CJS disk cache
date: 2026-12-23
author: AlfayezDev
touches:
  - src/core/hermes.ts#buildNativeBundle
  - src/core/dev-cache.ts#DevModuleDiskCache
  - src/core/dev-bundle.ts#NativeDevBundler
  - src/react-native/entry.ts#generateReactNativeVirtualEntry
---

## Decided
- Release IIFE (`src/core/hermes.ts`): emit Metro globals (`__BUNDLE_START_TIME__`, `__DEV__`, `global`, `process.env.NODE_ENV`) in `banner` and bind a module-scoped fallback `var require = ...` in `intro` (without setting `globalThis.require`) so UMD wrappers checking `typeof require === "function"` (e.g. `moment/locale/*`) take the CJS branch instead of falling through to `factory(global.moment)` and throwing `TypeError`.
- Dev pipeline (`src/core/dev-bundle.ts`, `src/core/dev-cache.ts`): use async `esbuild.transform` across waves, lazy `TraceMap` and lazy `/index.bundle.map` serialization, and a V8 binary disk cache (`.v8` + lazy `.maps.v8` sidecar) with config/lockfile fingerprinting and directory-`mtimeMs` validation for cached project resolutions.
- Virtual entry (`src/react-native/entry.ts`): preload `expo/virtual/streams.js` only (`expo/build/Expo.fx.js` already imports `./winter`).

## Tried and ruled out
- Monolithic JSON dev cache with inline source maps: ~63 MB and ~450 ms `JSON.parse` on a 5,694-module app vs ~78 ms with V8 binary + lazy `.maps.v8` sidecar.
- Re-resolving all project imports on every warm restart: ~650 ms overhead on 10k+ edges; directory `mtimeMs` validation preserves zero-stale-resolution correctness at ~2 ms cost.
