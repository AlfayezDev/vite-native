---
title: Anchor hermesc through react-native and run Fast Refresh VM tests in one context
author: AlfayezDev
date: 2026-12-23
id: l-f2d5388d
scope: repo
status: active
src: agent
touches:
  - "src/core/hermes.ts#findHermesc"
  - "tests/runtime/fast-refresh.test.ts#createFastRefreshSandbox"
---

## Decided
- Resolve `hermes-compiler/package.json` from `react-native/package.json` first (before app root or self fallback) so strict pnpm layouts always find `hermesc` and bytecode versions match the installed React Native Hermes VM.
- Load `react-refresh/runtime` and compiled test modules inside one shared `vm.createContext(...)` + `vm.runInContext(...)` realm in Fast Refresh unit tests.

## Tried and ruled out
- Resolving `hermes-compiler` only from project root: fails under strict pnpm where `hermes-compiler` is a transitive dependency of `react-native`.
- Loading `react-refresh/runtime` in the host realm or calling `vm.runInNewContext` per module: `react-refresh/runtime`'s `isLikelyComponentType` checks `type.prototype.__proto__ === Object.prototype`, which returns `false` across realms and falsely bails Fast Refresh out to full reload.

## In the code:
- `src/core/hermes.ts` (`findHermesc`)
- `tests/runtime/fast-refresh.test.ts` (`createFastRefreshSandbox`)
