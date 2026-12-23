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

For libraries that require a Babel transform not built into Oxc (for example `@expo/ui/babel-plugin`, legacy decorators, or custom macros), pass `babel` options scoped tightly to the files that need it so the rest of your codebase stays on the Rust Oxc fast path:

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
- **Custom asset extensions:** Add extra binary extensions via `assetExtensions`:
  ```ts
  viteNative({ assetExtensions: [".glsl", ".tflite"] });
  ```
- **Raw text imports:** Standard Vite `?raw` works on native (`import shader from "./blur.glsl?raw"`).
- **SVG components:** Instead of Metro's `react-native-svg-transformer`, add a Vite SVG plugin in `vite.config.ts`.

---

## Styling & CSS Imports

If you share components between Web and Native and import `.css` files:
- By default (`css: "ignore"`), unhandled `.css` imports on native resolve to an empty module so universal imports don't crash.
- Set `css: "error"` to fail loudly on unhandled `.css` imports.
- If you register a Vite CSS/Tailwind plugin targeting the native environments, it runs ahead of the fallback.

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
- **Terminal shortcuts (`vite-native dev`):** `r` reloads all connected devices (works even during a RedBox crash via `WS /message`), `d` opens the native DevMenu, `c` clears the terminal, `q` quits.

---

## Migrating From Metro

Run `npx vite-native doctor` first—it scans your `metro.config.*` and flags Metro-specific wiring automatically.

| Metro (`metro.config.js` / `babel.config.js`) | `vite-native` (`vite.config.ts`) |
|---|---|
| `resolver.extraNodeModules` / `babel-plugin-module-resolver` | Standard Vite `resolve.alias` |
| `resolver.assetExts.push("db")` | `viteNative({ assetExtensions: [".db"] })` |
| `resolver.sourceExts` | Handled automatically (`.ios`/`.android`/`.native` + `.ts`/`.tsx`/`.js`/`.jsx`) |
| `transformer.babelTransformerPath` (`react-native-svg-transformer`) | Standard Vite plugin in `plugins: [...]` |
| `withNativeWind(config, ...)` | Wire Tailwind/NativeWind Vite plugin in `vite.config.ts` |
| `babel-preset-expo` (Flow, TS, JSX, Fast Refresh, `expo-router`, `Platform.select`, Hermes) | Built into `vite-native` (Rust Oxc + selective cached Babel) |
| `react-native-worklets/plugin` or `react-native-reanimated/plugin` | Auto-detected (`worklets: "auto"`) |
| `babel-plugin-react-compiler` | Auto-detected from `app.config` (`reactCompiler: "auto"`) |
| Custom Babel plugin in `babel.config.js` | `viteNative({ babel: { plugins: [...], include: [...] } })` |
| `metro.config.js` `watchFolders` (monorepos) | Native Vite / pnpm workspace resolution + `singletons` |

### Known Boundaries

- **`eas update` / `expo export`:** Local native builds and **EAS Build** use `vite-native` automatically through the Gradle/Xcode hooks. `expo export` / `eas update` currently hardcodes Metro inside Expo CLI; for custom OTA pipelines, run `npx vite-native build --platform android|ios` to emit `.hbc`, `.hbc.map`, assets, and `manifest.json` directly.
