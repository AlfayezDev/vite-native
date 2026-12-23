---
title: "Match app codegen version, lower dev import(), and preload Expo winter/streams polyfills"
author: AlfayezDev
date: 2026-12-23
branch: master
id: l-a99903b1
scope: repo
status: active
src: agent
touches:
  - "src/core/babel.ts#createBabelPluginResolver"
  - "src/core/dev-bundle.ts#rewriteDynamicImportsForHermes"
  - "src/react-native/entry.ts#generateReactNativeVirtualEntry"
---

## Decided
- Resolve Babel plugins (especially `@react-native/babel-plugin-codegen`) through the app's own `babel-preset-expo` / `expo` / `react-native` / `@react-native/babel-preset` chain before falling back to `vite-native`'s own `node_modules`, and include the resolved codegen path in the disk cache key (`codegen-v2`).
- Rewrite static ES `import("...")` expressions into `Promise.resolve().then(() => require("..."))` inside `NativeDevBundler` (`rewriteDynamicImportsForHermes`) before `extractStaticRequires`.
- Auto-preload `expo/virtual/streams.js` (`ReadableStream`) and `expo/build/winter` after `InitializeCore` in `generateReactNativeVirtualEntry` when installed in the project.

## Tried and ruled out
- Falling back to `vite-native`'s RN 0.89 `@react-native/babel-plugin-codegen` for an RN 0.88 app: emits `ConditionallyIgnoredEventHandlers` from `react-native/unstable-internals-do-not-use` which is `undefined` on RN 0.88 and crashes at startup.
- Leaving esbuild CJS `import("...")` untouched in dev bundles: Hermes does not support native ES dynamic `import()` syntax and throws `SyntaxError: Invalid expression encountered`.
- Omitting `expo/virtual/streams.js` from the virtual entry: `expo/fetch` expects Metro's injected `ReadableStream` global and throws `ReferenceError: Property 'ReadableStream' doesn't exist` on live network responses.

## In the code:
- `src/core/babel.ts` (`createBabelPluginResolver`)
- `src/core/transform.ts` (`codegenPlugin` cache key `codegen-v2`)
- `src/core/dev-bundle.ts` (`rewriteDynamicImportsForHermes`)
- `src/react-native/entry.ts` (`generateReactNativeVirtualEntry`)
