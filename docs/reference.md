# Reference

- [Options of the Vite plugin](#options-of-the-vite-plugin)
- [Options of the Expo plugin](#options-of-the-expo-plugin)
- [Commands](#commands)
- [Imports](#imports)
- [Adapters for other frameworks](#adapters-for-other-frameworks)
- [What the dev server answers](#what-the-dev-server-answers)

## Options of the Vite plugin

```ts
// vite.config.ts
import { viteNative } from "@alfayez-dev/vite-native/vite";

viteNative({ assetExtensions: [".glsl"] });
```

`vite-native dev`, `bundle`, `build` and `export` read them from `vite.config` too.

| Option | Type | Default | |
|---|---|---|---|
| `entryFile` | `string` | `main` in `package.json`, or `index` | Relative to the app |
| `platforms` | `("ios" \| "android")[]` | both | What `vite dev` serves |
| `port` | `number \| "shared"` | `8081` | Where apps connect. `"shared"` uses the port of the web app |
| `host` | `string` | `"0.0.0.0"` | The address to listen on |
| `fastRefresh` | `boolean` | `true` | |
| `devMiddleware` | `boolean` | `true` | React Native DevTools. Off with `NODE_ENV=test` |
| `onDeviceLog` | `(platform, level, args) => void` | prints them | Receives the `console` calls of the app |
| `worklets` | `boolean \| "auto" \| { enabled?, include?, all? }` | `"auto"` | The [Worklets plugin](./guides.md#reanimated-and-worklets). `all` runs it on every file of yours |
| `reactCompiler` | `boolean \| "auto" \| object` | `"auto"` | [React Compiler](./guides.md#react-compiler-and-other-babel-plugins), or its options |
| `babel` | `{ plugins?, include?, exclude? }` | | Other Babel plugins, and the files they run on |
| `maxWorkers` | `number` | up to `4` | Most threads that may run Babel at once |
| `routerRoot` | `string` | from the app config, `app` or `src/app` | The folder of the Expo Router routes |
| `routerImportMode` | `"sync" \| "lazy"` | `"sync"` | `"lazy"` loads each route when it is opened |
| `assetExtensions` | `string[]` | `[]` | More types of assets. `"!.svg"` removes one |
| `css` | `"ignore" \| "error"` | `"ignore"` | What to do with `.css` imports that no plugin handles |
| `alias` | `Record<string, string>` | `{}` | Aliases for native code only, on top of `resolve.alias` |
| `singletons` | `string[]` | React, React Native, Expo | More packages that must only exist once |
| `resolve.conditions` | `string[]` | `[]` | More conditions for `exports` in `package.json`, like Metro's `unstable_conditionNames` |
| `resolve.mainFields` | `string[]` | `["react-native", "browser", "main"]` | Adding `"module"` can make bundles smaller, but uses other files than Metro |
| `resolve.extraNodeModules` | `Record<string, string>` | `{}` | Paths or packages to use for packages that are not installed |
| `resolve.exportsFromPackageRoot` | `boolean` | as Expo or React Native | Metro's `unstable_resolveExportsFromPackageRoot` and `unstable_applyBrowserSpecAfterExports`, which are on since Expo 59 and React Native 0.89 |
| `treeShakeReactNativeImports` | `boolean` | in release builds | Imports only what you use from `react-native` |
| `stubbedPackages`, `stubbedFiles`, `stubbedDirectories` | `string[]` | `[]` | What to leave out. Using it throws an error in the app |
| `env` | `Record<string, string>` | `{}` | More variables for `process.env` and `import.meta.env` |
| `cacheDir` | `string` | `.vite-native/cache` | |
| `resetCache` | `boolean` | `false` | Ignores what earlier builds cached |
| `target` | `"web" \| "native"` | `"web"` | With `"native"`, `vite build` makes a native bundle |
| `buildPlatform` | `"ios" \| "android"` | `"android"` | The platform of that bundle |
| `bytecode` | `boolean` | `true` | Whether that bundle is Hermes bytecode |
| `adapter` | `NativeFrameworkAdapter` | React | See [below](#adapters-for-other-frameworks) |

## Options of the Expo plugin

| Option | Type | Default | |
|---|---|---|---|
| `enabled` | `boolean` | `true` | `false` goes back to Metro at the next `prebuild` |
| `packageName` | `string` | `"@alfayez-dev/vite-native"` | The package that Gradle and Xcode look for |

## Commands

| Command | | Flags |
|---|---|---|
| `vite-native dev` | Starts the dev server. Also `start` | `--port`, `-p`, `--host`, `--entry-file`, `--reset-cache` |
| `vite-native android`, `vite-native ios` | Starts the dev server, then builds and opens the app | The same, and those of `expo run` or `react-native run` |
| `vite-native bundle` | What Gradle and Xcode run for a release build | `--platform`, `--dev`, `--entry-file`, `--bundle-output`, `--sourcemap-output`, `--assets-dest`, `--asset-catalog-dest`, `--minify`, `--bytecode`, `--keep-js`, `--max-workers`, `--reset-cache`, `--report` |
| `vite-native build` | Writes bytecode and assets to `.vite-native/dist` | `--platform`, `--dev`, `--entry-file`, `--out-dir`, `--no-bytecode`, `--keep-js`, `--reset-cache`, `--report` |
| `vite-native export` | Writes an [update](./guides.md#publishing-updates) for `expo-updates` to `dist` | `--platform`, `--output-dir`, `--entry-file`, `--no-bytecode`, `--embedded-manifest`, `--reset-cache` |
| `vite-native init` | Sets up `app.json`, `package.json`, `metro.config.js`, `react-native.config.js`, `.gitignore`, Gradle and Xcode, as far as your app has them | `--vite-config` |
| `vite-native doctor` | Checks versions and setup | |

React Native apps have port 8081 compiled in. `vite-native android --port 8090` builds the other port into the debug app. An app built without it keeps loading from 8081, whatever port the dev server uses.

## Imports

| Import | |
|---|---|
| `@alfayez-dev/vite-native` | Both plugins, the dev server, the bundler, `exportNativeUpdate` and the types |
| `@alfayez-dev/vite-native/vite` | `viteNative` |
| `@alfayez-dev/vite-native/expo` | `withViteNative`, and the functions that edit Gradle and Xcode |
| `@alfayez-dev/vite-native/server` | `startNativeDevServer` |
| `@alfayez-dev/vite-native/bundler` | `buildNativeBundle`, `compileToHermesBytecode`, `findHermesc` |
| `@alfayez-dev/vite-native/adapter` | The types of adapters and options |
| `@alfayez-dev/vite-native/protocol` | The messages between dev server and app, with functions that check them |
| `@alfayez-dev/vite-native/hmr-client` | The part of Fast Refresh that runs in the app |
| `@alfayez-dev/vite-native/metro` | `webOnly`, which [keeps Metro for web](./guides.md#keeping-metro-for-web) |
| `@alfayez-dev/vite-native/commands` | `commands`: `start` and `bundle` for React Native's own CLI |
| `@alfayez-dev/vite-native/react-native.config` | The same two as `vite-start` and `vite-bundle`, which React Native's CLI finds itself |

## Adapters for other frameworks

An adapter lets a framework other than React use the bundler and the dev server. `expo-svelte` is built on one.

```ts
import { buildNativeBundle, type NativeFrameworkAdapter } from "@alfayez-dev/vite-native";

const adapter: NativeFrameworkAdapter = {
  name: "my-framework",
  extensions: () => [".custom"],
  virtualEntry: () => `import App from "./App.custom"; globalThis.__mount(App);\n`,
  useReactFastRefresh: () => false,
  transformPlugins: () => [
    {
      name: "my-framework:compile",
      transform(code, id) {
        if (!id.endsWith(".custom")) return null;
        return { code: compileCustom(code), map: null };
      },
    },
  ],
};

await buildNativeBundle({ root: process.cwd(), platform: "android", adapter });
```

You will probably need some of these too:

- `cacheKey` is a string that changes with everything that affects how the adapter compiles, such as its settings and the compiler's version. Without it, the dev server reuses files that were compiled with the old settings.
- `resolveFile(file, importer)` returns another file to use instead of the one an import was resolved to, such as your own renderer for React Native's. Throw an error to refuse a file.
- `onFileEvent(event, file, options, { hasModule, invalidate })` compiles virtual modules again after an edit, such as a table of routes. The app only gets the ones that changed.
- `trustsSideEffects: true` also leaves out unused modules of packages that list their files with side effects in `package.json`. By default they run, like in Metro.
- `stubMessage(name)` is the error for something that `stubbedPackages`, `stubbedFiles` or `stubbedDirectories` left out.

Without `useReactFastRefresh`, an edit runs the modules above the changed file again, up to the ones that call `import.meta.hot.accept(callback)`. The virtual entry is the usual place for that call, with a callback that shows the app again.

## What the dev server answers

These are the addresses that React Native and Expo expect, plus one for updates.

| Request | |
|---|---|
| `GET /status` | `packager-status:running` |
| `GET /`, `/manifest`, `/index.exp` | The Expo manifest. A browser that opens `/` gets the web app |
| `GET /*.bundle?platform=android` | The development bundle |
| `GET /*.map?platform=android` | Its source map |
| `GET /assets/...`, `/assets?unstable_path=...` | An image or font, in the size and for the platform asked for |
| `POST /symbolicate` | Turns the stack of an error into places in your files |
| `POST /open-stack-frame` | Opens a file in your editor |
| `GET /reload` | Reloads all connected apps |
| `/open-debugger`, `/debugger-frontend`, `/json`, `/inspector/*` | React Native DevTools |
| WebSocket `/message` | Reloads, and opens the dev menu |
| WebSocket `/__vite_native_hmr?platform=android` | Edits, compile errors and logs |

The last one sends `connected`, `update`, `error` and `reload` to the app, and gets `log` back. `@alfayez-dev/vite-native/protocol` has their types.
