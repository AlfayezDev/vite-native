---
title: Register Vite 8 native platform plugins via applyToEnvironment instead of mutating configResolved
author: AlfayezDev
date: 2026-12-23
id: l-a250838d
scope: repo
status: active
src: agent
touches:
  - "src/plugins/vite.ts#viteNative"
  - "src/core/dev-server.ts#createNativeEnvironmentSetup"
---

## Decided
- Return per-platform proxy plugins with `applyToEnvironment: (env) => env.name === platform` directly from `viteNative()`, delegating to lazily initialized platform resolve/transform pipelines in `PlatformBundleSetup`.

## Tried and ruled out
- Pushing platform plugins onto `config.environments[platform].plugins` inside `configResolved`: in Vite 8, `config.environments[platform]` is `ResolvedEnvironmentOptions` and has no `.plugins` array at `configResolved`, throwing `TypeError: undefined is not an object (evaluating 'envCfg.plugins.some')`.

## In the code:
- `src/plugins/vite.ts` (`viteNative`, `platformPlugins`)
- `src/core/dev-server.ts` (`PlatformBundleSetup.pluginsByPlatform`, `createNativeEnvironmentSetup`)
