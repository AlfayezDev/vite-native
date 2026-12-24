# Guides & Metro Migration

## `expo-router` & `require.context`

`vite-native` supports `expo-router` out of the box with zero Babel plugins:

- Automatically detects your routes root (`routerRoot` option → `expo-router` plugin `root` in `app.config` → `app/` → `src/app/`).
- Rewrites `process.env.EXPO_ROUTER_APP_ROOT` to the exact relative path from each importing file (safe under strict pnpm and monorepos) and `process.env.EXPO_ROUTER_IMPORT_MODE` to `"sync"` (or `"lazy"` via `routerImportMode: "lazy"`).
- Virtualizes static `require.context(...)` calls via Oxc AST, excluding other-platform files (`.web.*`, `.ios.*` on Android, `.android.*` on iOS).
- Watches registered context directories in dev—**adding or deleting a route file under `app/` hot-updates routes immediately** without restarting the server.

```ts
viteNative({
  routerRoot: "src/app",
  routerImportMode: "sync", // or "lazy"
});
```

---

## Reanimated & Worklets

When `react-native-worklets` or `react-native-reanimated` is installed, `vite-native` auto-detects its Babel plugin (`worklets: "auto"` by default) and runs it **selectively** (disk-cached) only on files containing `"worklet"` or Reanimated/Gesture worklet hooks (`useAnimatedStyle`, `useDerivedValue`, `useFrameCallback`, `runOnUI`, `Gesture.Pan`, `withSpring`, etc.).

If a third-party or local helper defines worklets without those keywords, widen matching explicitly:

```ts
viteNative({
  worklets: {
    enabled: true,
    include: [/src\/animations\//, /\bmyCustomWorkletHelper\b/],
    // Or `all: true` to run the worklets plugin on every non-node_modules JS/TS file
  },
});
```

Disable completely with `worklets: false`.

---

## React Compiler

`reactCompiler: "auto"` (the default) checks `experiments.reactCompiler` in `app.json` / `app.config.ts` and runs `babel-plugin-react-compiler` on non-`node_modules` files when enabled and installed. You can also configure it directly:

```ts
viteNative({
  reactCompiler: {
    target: "19",
  },
});
```

---

## Custom Babel Escape Hatch

For libraries that require a Babel transform not built into Oxc (for example `@expo/ui/babel-plugin`, custom macros, or decorators in an app without Expo), pass `babel` options scoped tightly to the files that need it so the rest of your codebase stays on the Rust Oxc fast path:

```ts
viteNative({
  babel: {
    plugins: ["@expo/ui/babel-plugin"],
    include: [/src\/native-ui\//],
    exclude: [/node_modules/],
  },
});
```

---

## Assets, Fonts, `?raw` & SVGs

- **Scale & platform resolution:** `import logo from "./logo.png"` and `require("./logo.png")` automatically discover `@1x`, `@1.5x`, `@2x`, `@3x`, `@4x` and `.android`/`.ios`/`.native` variants, parse PNG/JPEG/GIF/WebP dimensions from binary headers, register with React Native's `AssetRegistry`, and emit Android `drawable-*`/`raw/` or iOS `assets/` trees on release builds.
- **Asset types:** the built-in list includes every type in Expo's Metro config. Add more with `assetExtensions`, or remove one with `!` when a plugin should handle it:
  ```ts
  viteNative({ assetExtensions: [".glsl", ".tflite", "!.yaml"] });
  ```
- **Raw text imports:** Standard Vite `?raw` works on native (`import shader from "./blur.glsl?raw"`).
- **SVG components:** install `react-native-svg`, `vite-plugin-svgr` and `@svgr/plugin-jsx`, then import `./logo.svg?react`:
  ```ts
  // vite.config.ts
  export default defineConfig({
    plugins: [viteNative(), svgr({ svgrOptions: { native: true, plugins: ["@svgr/plugin-jsx"] } })],
  });
  ```
  A plain `./logo.svg` import stays an asset. To make those components too, as `react-native-svg-transformer` does, pass `assetExtensions: ["!.svg"]` and `include: "**/*.svg"`.

---

## Vite Plugins

The plugins in `vite.config` run on native code in `vite-native dev`, release builds and `vite-native export`. Their `buildStart`, `resolveId`, `load` and `transform` hooks run; hooks that write output, such as `generateBundle`, do not, because they are meant for a web build.

`vite:*`, `@vitejs/plugin-react` and `@tailwindcss/vite` are skipped. To keep another web plugin away from native code, give it `applyToEnvironment: (env) => env.name === "client"`.

A `resolveId` hook can replace a file inside React Native, as Metro's `resolveRequest` does. Release builds import React Native's files directly, so `import { Modal } from "react-native"` in a package reaches the hook as `react-native/Libraries/Modal/Modal`, imported by that package.

---

## Styling & CSS Imports

If you share components between Web and Native and import `.css` files:
- By default (`css: "ignore"`), unhandled `.css` imports on native resolve to an empty module so universal imports don't crash.
- Set `css: "error"` to fail loudly on unhandled `.css` imports.
- A Vite plugin with `enforce: "pre"` that turns `.css` into JavaScript runs ahead of the fallback.
- NativeWind is not supported yet: its compiler ships only as a Metro transformer.

---

## Monorepos & Strict pnpm

1. **Duplicate React prevention:** `vite-native` pins `react`, `react-native`, `react/jsx-runtime`, `react/jsx-dev-runtime`, `expo`, `expo-router`, and `expo-modules-core` to resolve from `<projectRoot>/package.json` so workspace symlinks never load two copies of React. Add extra singletons with `singletons: ["react-native-reanimated", "@tanstack/react-query"]`.
2. **pnpm-safe `expo/AppEntry.js`:** `expo/AppEntry.js` hardcodes `import App from '../../App'`, which breaks when `expo` lives inside `.pnpm/`. `vite-native` detects `expo/AppEntry` and emits a clean virtual entry pointing directly at `<projectRoot>/App`.
3. **Environment variables:** Loads `.env` and `.env.local` from workspace ancestors (up to 2 levels) and project root, inlining `EXPO_PUBLIC_*`, `PUBLIC_*`, and `VITE_*` onto both `process.env.*` and `import.meta.env.*`.

---

## Debugging, DevTools & Terminal Controls

- **Hermes / React Native DevTools:** `@react-native/dev-middleware` is mounted automatically (`/open-debugger`, `/debugger-frontend`, `/json`, `WS /inspector/*`).
- **Source maps & stack traces:** `GET /*.map` serves an ECMA-426 v3 index source map; `POST /symbolicate` maps Hermes frames back to original `.tsx`/`.ts` lines. Release builds compose `.hbc.map` back to original source via `@jridgewell/remapping`.
- **Open stack frame in editor:** Click any frame in RedBox/LogBox with `REACT_EDITOR=code` (or `cursor`, `VISUAL`, `EDITOR`) set.
- **Terminal shortcuts (`vite-native dev`):** `r` reloads all connected devices (also after a crash). On iOS, React Native only starts listening for this once a bundle has loaded, so after a syntax error on the first load, use the **Reload** button or ⌘R on the error screen, `d` opens the native DevMenu, `c` clears the terminal, `q` quits.

---

## Migrating From Metro

Run `npx vite-native doctor` first—it scans your `metro.config.*` and flags Metro-specific wiring automatically.

| Metro (`metro.config.js` / `babel.config.js`) | `vite-native` (`vite.config.ts`) |
|---|---|
| `resolver.extraNodeModules` | `viteNative({ resolve: { extraNodeModules: { ... } } })`. An alias would also replace the copy that a package brings itself |
| `babel-plugin-module-resolver` | Standard Vite `resolve.alias` |
| `resolver.assetExts.push("db")` | `viteNative({ assetExtensions: [".db"] })` |
| `resolver.sourceExts` | Handled automatically (`.ios`/`.android`/`.native` + `.ts`/`.tsx`/`.js`/`.jsx`), in the order of Expo's or React Native's default config |
| `resolver.unstable_conditionNames` | `viteNative({ resolve: { conditions: ["browser", "require"] } })` |
| `resolver.resolverMainFields` | `viteNative({ resolve: { mainFields: ["react-native", "main"] } })` |
| `maxWorkers` / `--max-workers` | `viteNative({ maxWorkers: 2 })` / `--max-workers` |
| `transformer.babelTransformerPath` (`react-native-svg-transformer`) | Standard Vite plugin in `plugins: [...]` |
| `withNativeWind(config, ...)` | Not supported yet |
| `resolver.resolveRequest` | A Vite plugin with `resolveId` |
| `server.enhanceMiddleware` | A Vite plugin with `configureServer` |
| `babel-preset-expo` (Flow, TS, JSX, Fast Refresh, `expo-router`, `Platform.select`, Hermes) | Built into `vite-native` (Rust Oxc + selective cached Babel) |
| `react-native-worklets/plugin` or `react-native-reanimated/plugin` | Auto-detected (`worklets: "auto"`) |
| `babel-plugin-react-compiler` | Auto-detected from `app.config` (`reactCompiler: "auto"`) |
| Custom Babel plugin in `babel.config.js` | `viteNative({ babel: { plugins: [...], include: [...] } })` |
| `metro.config.js` `watchFolders` (monorepos) | Native Vite / pnpm workspace resolution + `singletons` |

### Differences From Metro

`tests/parity` bundles the same code with Metro and `vite-native`, runs both and compares the results: which file each import gets, strict mode, class fields, `Platform`, module interop and more. It does so for Expo and for bare React Native, in development and release. These differences are known:

- Release builds leave out code that nothing uses, which Metro keeps and runs. A module that only does something when it loads is kept, unless its package sets `"sideEffects": false`.
- Class and function names are shortened in release builds, as Metro does, but to other names. Do not rely on `constructor.name`.
- In a function that has its own variable or parameter called `Platform` or `process`, `Platform.OS` or `process.env.NODE_ENV` is left alone. Expo's Babel preset replaces that too.
- In development, importing files from inside `react-native` (`react-native/Libraries/...`) does not print Metro's warning that this is deprecated.
- In files with Flow types, React Compiler runs after the types are removed. It leaves out a `component` without hooks or JSX, and may memoize by other values.
- `module.id` is a path in development and missing in release builds, where Metro has a number. There is no global `__d`, and `require.context` only works when called with values known at build time.
- In development, a file that both imports and requires the same package gets one file of it for both.
- In release builds, code that replaces an exported function (`require("./a").b = other`) also changes the calls that `./a` makes to it. In Metro, only other modules see the new one.
- When two `export * from` of a file share a name, Metro uses the first. Release builds leave the name out and print a warning.
- Bare React Native: ES modules with their own `"use strict"` do not run in strict mode in release builds.
- Bare React Native: in release builds, code can replace exported functions from outside, but not other exports.
- Bare React Native: importing a default and names from the same CommonJS module also finds names that `module.exports` inherits, hides from `Object.keys` or gets later. In Metro those are `undefined`.
- Bare React Native before 0.89: Metro assigns class fields (`this.a = 1`) in release builds, where `vite-native` defines them.

### Known Boundaries

- **DOM components (`"use dom"`) and `expo-widgets`:** not supported yet. A file with `"use dom"` stops the build with an error.
- **`eas update` / `expo export`:** these run Metro when they bundle. To publish an update built by `vite-native`, export it first and tell EAS to skip its own bundler:

  ```bash
  npx vite-native export --platform all   # writes dist/
  eas update --skip-bundler               # publishes dist/
  ```

  Updates exported this way are tested on an iOS simulator and an Android emulator with `expo-updates` and a local update server. Publishing through EAS itself has not been tested yet.
- **`expo-updates` in native builds:** release builds list their assets through `vite-native`, so Metro does not start.
