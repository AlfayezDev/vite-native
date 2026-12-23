---
title: Strip TypeScript before Worklets Babel and guard try-catch requires and stray Flow annotations
author: AlfayezDev
date: 2026-12-23
branch: master
id: l-56bc6d6e
scope: repo
status: active
src: agent
touches:
  - "src/react-native/babel-compat.ts#createReactBabelCompatPlugins"
  - "src/core/resolve.ts#createNativeResolvePlugin"
  - "src/core/dev-bundle.ts#findTryGuardedRequires"
  - "src/core/transform.ts#isFlowFile"
---

## Decided
- Strip TypeScript via `stripTypeScriptFast` before running `react-native-worklets/plugin` or other Babel plugins, and omit `"jsx"` from Babel `parserOpts.plugins` on `.ts` files.
- Expand filesystem `resolve.alias` prefixes before `@2x`/`@3x`-only asset discovery, separate bare package aliases from file aliases, and enable top-level `resolve.tsconfigPaths: true` in Vite 8 dev servers.
- Detect `try { require(...) } catch {}` specifiers via `findTryGuardedRequires` so missing optional peers resolve to runtime-throwing optional stubs in dev (matching Rolldown & Metro).
- Fall back to Oxc JSX parse verification in `isFlowFile` when `.js` files contain parameter type annotations without `@flow` (e.g. `react-native-modal-datetime-picker`).

## Tried and ruled out
- Running `react-native-worklets/plugin` directly on raw `.ts` files with `parserOpts.plugins: ["jsx", "typescript"]`: leaves dangling TS function overloads (`export function f(): T;` above `export const f = ...`) causing Rolldown duplicate-identifier errors, and misparses `.ts` angle-bracket casts (`<Type>{}`) as JSX.
- Treating unresolved `try`-guarded `require()` as fatal in `dev-bundle.ts` or treating bare package aliases (`buffer: "@craftzdog/react-native-buffer"`) as filesystem paths: breaks real RN apps with optional native SDKs and Node polyfill aliases.

## In the code:
- `src/react-native/babel-compat.ts` (`createReactBabelCompatPlugins`)
- `src/core/resolve.ts` (`applyFileAliasPrefix`, `applyPackageAlias`, `createNativeResolvePlugin`)
- `src/core/dev-bundle.ts` (`findTryGuardedRequires`, `resolveDep`)
- `src/core/dev-server.ts` & `src/plugins/vite.ts` (`resolve: { tsconfigPaths: true }`)
- `src/core/transform.ts` (`isFlowFile`, `quickCryptoCompatPlugin`)
