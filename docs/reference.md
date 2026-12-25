# API, CLI & Protocol Reference

## Package Exports

| Subpath | Format | Purpose |
|---|---|---|
| `vite-native` | ESM + `.d.ts` | Unified barrel: `viteNative`, `withViteNative`, `startNativeDevServer`, `buildNativeBundle`, `compileToHermesBytecode`, `findHermesc`, `reactNativeAdapter`, and all public types |
| `vite-native/vite` | ESM + `.d.ts` | `viteNative(options)` Vite 8 plugin |
| `vite-native/expo` / `vite-native/app.plugin` | CJS + ESM + `.d.ts` | `withViteNative` Expo Config Plugin + `applyGradleViteBundler` / `applyXcodeViteEnv` |
| `vite-native/server` | ESM + `.d.ts` | `startNativeDevServer(options)` programmatic dev server |
| `vite-native/bundler` | ESM + `.d.ts` | `buildNativeBundle(options)`, `compileToHermesBytecode()`, `findHermesc()` |
| `vite-native/adapter` | ESM + `.d.ts` | `NativeFrameworkAdapter` & option types for custom renderers |
| `vite-native/protocol` | ESM + `.d.ts` | Shared HTTP/WS wire types & runtime parsers (`parseHmrServerMessage`, `parseHmrClientMessage`, `parseSymbolicateRequest`, `assertNativePlatform`, ...) |
| `vite-native/hmr-client` | TS source + `.d.ts` | Device-side `HMRClient` implementing `HMRClientNativeInterface` |
| `vite-native/react-native.config` | ESM | Bare React Native Community CLI plugin (`vite-start`, `vite-bundle`) |

---

## Vite 8 Plugin — `viteNative(options)`

```ts
import { viteNative, type ViteNativePluginOptions } from "@alfayez-dev/vite-native/vite";
```

| Option | Type | Default | Description |
|---|---|---|---|
| `platforms` | `readonly ("ios" \| "android")[]` | `["android", "ios"]` | Native Vite 8 environments enabled during `vite dev` |
| `port` | `number \| "shared"` | `8081` | Port for the RN/Expo protocol. Uses a sidecar listener when Vite web runs on another port, or `"shared"` to mount on Vite's own port |
| `host` | `string` | `"0.0.0.0"` | Bind address for the sidecar listener |
| `entryFile` | `string` | auto | Explicit entry file relative to project root (defaults to `package.json` `main` / `index.*` / pnpm-safe `expo/AppEntry`) |
| `fastRefresh` | `boolean` | `true` | Rust Oxc React Fast Refresh instrumentation + boundary runtime in dev |
| `worklets` | `boolean \| "auto" \| { enabled?, include?, all? }` | `"auto"` | Selective Babel pass for `react-native-worklets/plugin` or `react-native-reanimated/plugin` |
| `reactCompiler` | `boolean \| "auto" \| Record<string, unknown>` | `"auto"` | Auto-detects `experiments.reactCompiler` in `app.config` and runs `babel-plugin-react-compiler` |
| `babel` | `{ plugins?, include?, exclude? }` | — | Scoped custom Babel plugin escape hatch |
| `routerRoot` | `string` | auto | Override `expo-router` app directory (`app/` or `src/app/`) |
| `routerImportMode` | `"sync" \| "lazy"` | `"sync"` | `process.env.EXPO_ROUTER_IMPORT_MODE` value for `expo-router` |
| `assetExtensions` | `readonly string[]` | `[]` | Extensions to add to the built-in asset types. `"!.svg"` removes one, so a plugin can handle it |
| `treeShakeReactNativeImports` | `boolean` | `!dev` | Rewrite `import { View, ... } from "react-native"` to deep subpaths |
| `maxWorkers` | `number` | up to `4` | Most threads that may run Babel at once, when many files need it |
| `css` | `"ignore" \| "error"` | `"ignore"` | Fallback for unhandled `.css` imports on native |
| `singletons` | `readonly string[]` | RN/React/Expo core | Additional package names pinned to resolve from `<root>/package.json` |
| `resolve.conditions` | `readonly string[]` | `[]` | Extra conditions for `exports` in `package.json`, like Metro's `unstable_conditionNames`. `react-native` and `import` or `require` always apply |
| `resolve.mainFields` | `readonly string[]` | `["react-native", "browser", "main"]` | Fields of `package.json` that name the main file. Adding `"module"` can make bundles smaller, but uses files that Metro does not |
| `resolve.exportsFromPackageRoot` | `boolean` | as Expo or React Native | Metro's `unstable_resolveExportsFromPackageRoot` and `unstable_applyBrowserSpecAfterExports`: on since Expo 59 and React Native 0.89 |
| `resolve.extraNodeModules` | `Record<string, string>` | `{}` | Paths or package names to use for packages that are not installed, like Metro's `extraNodeModules` |
| `stubbedPackages` / `stubbedFiles` / `stubbedDirectories` | `readonly string[]` | `[]` | Modules replaced with runtime-throwing stubs in native bundles |
| `env` | `Record<string, string>` | `{}` | Extra public env variables inlined onto `process.env` & `import.meta.env` |
| `cacheDir` | `string` | `.vite-native/cache` | Persistent SHA-256 disk transform cache directory |
| `resetCache` | `boolean` | `false` | Bypass reading persistent transform caches |
| `devMiddleware` | `boolean` | `NODE_ENV !== "test"` | Mount `@react-native/dev-middleware` for Hermes Chrome DevTools |
| `onDeviceLog` | `(platform, level, args) => void` | console logger | Custom handler for device `console.*` log relay |
| `target` | `"web" \| "native"` | `"web"` | When `"native"`, `vite build` builds a native Hermes bundle for `buildPlatform` |
| `buildPlatform` | `"ios" \| "android"` | `"android"` | Target platform when `target: "native"` |
| `alias` | `Record<string, string>` | `{}` | Native-only module aliases (merged over shared Vite `resolve.alias`, automatically stripping web-only `react-native-web` remaps) |
| `bytecode` | `boolean` | `true` | Emit `.hbc` bytecode via `hermesc` when `target: "native"` |
| `adapter` | `NativeFrameworkAdapter` | `reactNativeAdapter()` | Custom framework adapter |

---

## Expo Config Plugin — `withViteNative`

```ts
// app.config.ts
plugins: [["@alfayez-dev/vite-native", { enabled: true, packageName: "@alfayez-dev/vite-native" }]]
```

| Option | Type | Default | Description |
|---|---|---|---|
| `enabled` | `boolean` | `true` | Pass `false` to idempotently strip Vite Gradle/Xcode blocks and revert to Metro |
| `packageName` | `string` | `"@alfayez-dev/vite-native"` | Package name resolved by Gradle & Xcode to locate `dist/node/cli.js` |

---

## CLI Reference (`vite-native`)

| Command | Description | Key Flags |
|---|---|---|
| `vite-native dev` (alias `start`) | Start `:8081` Vite 8 dev server for iOS, Android, Expo Go & Dev Client | `--port`, `-p`, `--host` (default: all interfaces), `--entry-file`, `--reset-cache` |
| `vite-native bundle` | Drop-in React Native Gradle (`BundleHermesCTask`) & Xcode (`react-native-xcode.sh`) bundle hook | `--platform`, `--dev`, `--entry-file`, `--bundle-output`, `--sourcemap-output`, `--assets-dest`, `--asset-catalog-dest`, `--minify`, `--bytecode`, `--keep-js`, `--max-workers`, `--reset-cache`, `--report` |
| `vite-native build` | Standalone Hermes `.hbc` release build + `manifest.json` | `--platform android\|ios`, `--dev`, `--no-bytecode`, `--entry-file`, `--out-dir`, `--report`, `--keep-js`, `--reset-cache` |
| `vite-native export` | Export Expo Updates / OTA-compatible bundles (`metadata.json`, `.hbc`, hashed `assets/`, optional `app.manifest`) | `--platform android\|ios\|all`, `--output-dir`, `--entry-file`, `--no-bytecode`, `--embedded-manifest`, `--reset-cache` |
| `vite-native android` / `vite-native ios` | Start Vite dev server and launch `expo run:*` or `react-native run-*` | `--port`, `--host`, `--entry-file`, `--reset-cache`, plus passthrough flags |
| `vite-native init` | Wire `app.json`, `android/app/build.gradle`, and `ios/.xcode.env.local` | `--vite-config` |
| `vite-native doctor` | Verify Vite 8, React Native, `hermesc`, entry resolution, native wiring & `metro.config.*` hints | — |

**Using a port other than 8081:** React Native apps have port 8081 compiled in. `vite-native ios --port <port>` and `vite-native android --port <port>` build the port into the debug app. An app built without it keeps loading from 8081, even when `vite-native dev` runs on another port.

---

## Wire Protocol (`vite-native/protocol`)

### HTTP Endpoints

- `GET /status` → `200 text/plain` `"packager-status:running"`
- `GET /`, `/manifest`, `/index.exp` → Expo Updates v0 manifest (`expo-protocol-version: 0`, `expo-sfv-version: 0`, content-negotiating `multipart/mixed`, `application/expo+json`, `application/json`; browser `Accept: text/html` falls through to web Vite)
- `GET /*.bundle?platform=android|ios&dev=true` → Hermes-ready dev JS bundle
- `GET /*.map?platform=android|ios` → ECMA-426 v3 `sections` index source map
- `POST /symbolicate?platform=android|ios` → `SymbolicateRequest` → `SymbolicateResponse` (`400` on invalid JSON)
- `POST /open-stack-frame` → `OpenStackFrameRequest` → opens file:line in `$REACT_EDITOR` / `$EDITOR`
- `GET /assets/<path>?platform=...` & `GET /assets?unstable_path=<path>&platform=...` → scale/platform-resolved asset bytes
- `GET/POST /reload` → broadcasts HMR reload + `/message` JSON-RPC reload
- `/open-debugger`, `/debugger-frontend`, `/json`, `/json/list`, `/json/version` → `@react-native/dev-middleware`

### WebSocket Endpoints

- **`WS /__vite_native_hmr?platform=android|ios`**
  - Server → Device (`HmrServerMessage`):
    - `{ type: "connected" }`
    - `{ type: "update", modules, changedIds, inverseDeps, changeId, elapsedMs? }`
    - `{ type: "error", message, filename?, line?, column?, frame? }`
    - `{ type: "reload" }`
  - Device → Server (`HmrClientMessage`):
    - `{ type: "log", level, data: string[] }`
- **`WS /message`** — React Native PackagerConnection JSON-RPC v2 (`{ version: 2, method: "reload" | "devMenu" }`)
- **`WS /inspector/*`** — Hermes Chrome DevTools CDP proxy via `@react-native/dev-middleware`

---

## Custom Framework Adapters (`NativeFrameworkAdapter`)

Non-React native renderers (such as `expo-svelte`) can reuse the entire Vite 8 / Rolldown + Hermes engine by passing a `NativeFrameworkAdapter`:

```ts
import { buildNativeBundle, type NativeFrameworkAdapter } from "@alfayez-dev/vite-native";

const customAdapter: NativeFrameworkAdapter = {
  name: "my-renderer",
  extensions: () => [".custom"],
  virtualEntry: () => `import App from "./App.custom"; globalThis.__mount(App);\n`,
  useReactFastRefresh: () => false,
  transformPlugins: () => [
    {
      name: "my-renderer:compile",
      transform(code, id) {
        if (!id.endsWith(".custom")) return null;
        return { code: compileCustom(code), map: null };
      },
    },
  ],
};

await buildNativeBundle({ root: process.cwd(), platform: "android", adapter: customAdapter });
```

More hooks that most frameworks need:

- `resolveFile(file, importer)` returns another file to use instead of the one an import was resolved to, such as your own renderer for React Native's. Throw an error to refuse a file.
- `cacheKey` is a string that changes with everything that affects how the adapter compiles, such as its settings and the compiler's version. Without it, the dev server reuses files that were compiled with the old settings.
- `onFileEvent(event, file, options, { hasModule, invalidate })` recompiles virtual modules after an edit, such as a table of routes. The app only gets the ones that changed.
- `trustsSideEffects: true` also leaves unused modules out of packages that list their files with side effects in `package.json`. By default they run, like in Metro.
- `stubMessage(name)` is the error of a package or file that `stubbedPackages`, `stubbedFiles` or `stubbedDirectories` left out.

Without `useReactFastRefresh`, an edit runs the modules above the changed file again, up to the ones that call `import.meta.hot.accept(callback)`. The virtual entry is the usual place for it, with a callback that shows the app again.
