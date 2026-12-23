---
title: "Use virtual: specifiers instead of null-byte IDs inside generated require calls"
author: AlfayezDev
date: 2026-12-23
id: l-17a98682
scope: repo
status: active
src: agent
touches:
  - "src/react-native/expo-router.ts#transformExpoRouterAndRequireContext"
  - "src/react-native/adapter.ts#reactNativeAdapter"
  - "src/core/dev-bundle.ts#extractStaticRequires"
---

## Decided
- Emit human-readable `virtual:vite-native/...` specifiers inside generated `require(...)` calls (such as `require.context` rewrites) and map them to `\0vite-native:...` inside `resolveId`.
- Also decode `\0` escapes in `extractStaticRequires` as defense-in-depth when scanning esbuild CJS output.

## Tried and ruled out
- Emitting `require("\0vite-native:context:<hash>")` directly from AST transforms: esbuild re-encodes `\u0000` as `\0` (invalid JSON escape), causing `JSON.parse` decoding in `extractStaticRequires` to fall back to literal `\\0...` and fail module resolution.

## In the code:
- `src/react-native/expo-router.ts` (`VIRTUAL_CONTEXT_SPEC_PREFIX`, `transformExpoRouterAndRequireContext`)
- `src/react-native/adapter.ts` (`resolveId`)
- `src/core/dev-bundle.ts` (`extractStaticRequires`)
