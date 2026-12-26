# Guides

- [Moving from Metro](#moving-from-metro)
- [Keeping Metro for web](#keeping-metro-for-web)
- [Differences from Metro](#differences-from-metro)
- [Expo Router](#expo-router)
- [Reanimated and Worklets](#reanimated-and-worklets)
- [React Compiler and other Babel plugins](#react-compiler-and-other-babel-plugins)
- [Vite plugins](#vite-plugins)
- [Images, fonts and SVG](#images-fonts-and-svg)
- [CSS](#css)
- [Monorepos and pnpm](#monorepos-and-pnpm)
- [Environment variables](#environment-variables)
- [Debugging](#debugging)
- [Publishing updates](#publishing-updates)

## Moving from Metro

`npx vite-native doctor` reads your `metro.config.js` and says what to move. The options below go into `viteNative({ ... })` in `vite.config.ts`.

| `metro.config.js` | With `vite-native` |
|---|---|
| `resolver.assetExts.push("db")` | `assetExtensions: [".db"]` |
| `resolver.sourceExts` | Not needed. The order is that of Expo or React Native |
| `resolver.unstable_conditionNames` | `resolve: { conditions: ["browser"] }` |
| `resolver.resolverMainFields` | `resolve: { mainFields: ["react-native", "main"] }` |
| `resolver.extraNodeModules` | `resolve: { extraNodeModules: { ... } }`. An alias would also replace the copy that a package brings itself |
| `resolver.resolveRequest` | A Vite plugin with `resolveId` |
| `transformer.babelTransformerPath` | A Vite plugin with `transform`. For SVG, see [below](#images-fonts-and-svg) |
| `server.enhanceMiddleware` | A Vite plugin with `configureServer` |
| `watchFolders` | Not needed |
| `maxWorkers` | `maxWorkers: 2`, or `--max-workers 2` |
| `withNativeWind(config)`, `withUniwindConfig(config)` | Not supported yet |

| `babel.config.js` | With `vite-native` |
|---|---|
| `babel-preset-expo` | Not needed |
| `react-native-worklets/plugin`, `react-native-reanimated/plugin` | Not needed. They run when the package is installed |
| `babel-plugin-react-compiler` | Not needed with `experiments.reactCompiler` in the app config |
| `babel-plugin-module-resolver` | `resolve.alias` of Vite |
| Any other plugin | `babel: { plugins: [...], include: [...] }` |

`babel.config.js` itself is not read.

## Keeping Metro for web

`vite-native` only bundles Android and iOS. If your web app runs on Metro, through `expo start --web` or `expo export -p web`, keep `metro.config.js` and `babel.config.js` for it. A setting that both need has to be in both places.

Expo's CLI always bundles with Metro, and has no setting for another bundler. Someone who types `expo start` or `eas update` out of habit would get a bundle that you did not test. `webOnly` stops that with an error that names the command to use:

```js
const { getDefaultConfig } = require("expo/metro-config");
const { webOnly } = require("@alfayez-dev/vite-native/metro");

module.exports = webOnly(getDefaultConfig(__dirname));
```

`vite-native init` adds it. Put it around everything else in the file, and only once your release builds use `vite-native`, because Metro cannot make them afterwards.

## Differences from Metro

The tests bundle the same code with Metro and `vite-native`, run both and compare the results. They do so for Expo and for React Native without it, in development and in release builds. These differences are left:

- Release builds leave out code that nothing uses, which Metro keeps and runs. A module that only does something when it loads is kept, unless its package sets `"sideEffects": false`.
- Class and function names are shortened in release builds, as Metro does, but to other names. Do not rely on `constructor.name`.
- In a function that has its own variable or parameter called `Platform` or `process`, `Platform.OS` or `process.env.NODE_ENV` is left alone. Expo's Babel preset replaces that too.
- In development, importing files from inside `react-native` (`react-native/Libraries/...`) does not print Metro's warning that this is deprecated.
- In files with Flow types, React Compiler runs after the types are removed. It leaves out a `component` without hooks or JSX, and may memoize by other values.
- `module.id` is a path in development and missing in release builds, where Metro has a number. There is no global `__d`, and `require.context` only works when called with values known at build time.
- In development, a file that both imports and requires the same package gets one file of it for both.
- In release builds, code that replaces an exported function (`require("./a").b = other`) also changes the calls that `./a` makes to it. In Metro, only other modules see the new one.
- When two `export * from` of a file share a name, Metro uses the first. Release builds leave the name out and print a warning.

Without Expo, there are four more:

- ES modules with their own `"use strict"` do not run in strict mode in release builds.
- In release builds, code can replace exported functions from outside, but not other exports.
- Importing a default and names from the same CommonJS module also finds names that `module.exports` inherits, hides from `Object.keys` or gets later. In Metro those are `undefined`.
- Before React Native 0.89, Metro assigns class fields (`this.a = 1`) in release builds, where `vite-native` defines them.

DOM components (`"use dom"`) and `expo-widgets` do not work yet. A file with `"use dom"` stops the build with an error.

## Expo Router

Works without setup. The routes are read from the folder in the `expo-router` plugin's options, or else from `app` or `src/app`. You can add and delete routes while the dev server runs.

To load each route only when it is opened:

```ts
viteNative({ routerImportMode: "lazy" });
```

## Reanimated and Worklets

If one of the two packages is installed, its Babel plugin runs on every file that contains `"worklet"` or one of their functions, such as `useAnimatedStyle`, `runOnUI` or `Gesture.Pan`.

A helper of your own that turns a function into a worklet needs to be named, by path or by a pattern in the code:

```ts
viteNative({
  worklets: { include: [/src\/animations\//, /\bmyWorkletHelper\b/] },
});
```

`worklets: false` turns the plugin off.

## React Compiler and other Babel plugins

React Compiler follows `experiments.reactCompiler` in your app config. Its options go here, which also turns it on:

```ts
viteNative({ reactCompiler: { target: "19" } });
```

Other Babel plugins need to be listed. Oxc compiles your code much faster than Babel does, so limit each plugin to the files that need it:

```ts
viteNative({
  babel: {
    plugins: ["@expo/ui/babel-plugin"],
    include: [/src\/native-ui\//],
  },
});
```

## Vite plugins

The plugins in `vite.config` run on native code too, in development, in release builds and in `vite-native export`. Of their hooks, `buildStart`, `resolveId`, `load` and `transform` run. Hooks that write files, such as `generateBundle`, are meant for a web build and do not.

`vite:*`, `@vitejs/plugin-react` and `@tailwindcss/vite` are skipped. To keep another plugin away from native code, give it `applyToEnvironment: (env) => env.name === "client"`.

A `resolveId` hook can replace a file inside React Native, as Metro's `resolveRequest` does. Release builds import React Native's files directly, so `import { Modal } from "react-native"` in a package reaches the hook as `react-native/Libraries/Modal/Modal`, imported by that package.

## Images, fonts and SVG

`require("./logo.png")` and `import logo from "./logo.png"` find `@2x` and `@3x` files and those for one platform, such as `logo.android.png`. The file types are those of Expo's Metro config. Add your own, or remove one with `!` if a plugin should handle it:

```ts
viteNative({ assetExtensions: [".glsl", "!.yaml"] });
```

`import shader from "./blur.glsl?raw"` gives you the text of a file.

For SVG components, install `react-native-svg`, `vite-plugin-svgr` and `@svgr/plugin-jsx`:

```ts
import svgr from "vite-plugin-svgr";

export default defineConfig({
  plugins: [viteNative(), svgr({ svgrOptions: { native: true, plugins: ["@svgr/plugin-jsx"] } })],
});
```

`./logo.svg?react` is then a component, and `./logo.svg` stays an image. To make both a component, as `react-native-svg-transformer` does, pass `assetExtensions: ["!.svg"]` to `viteNative` and `include: "**/*.svg"` to `svgr`.

## CSS

Native code ignores `.css` imports, so components can be shared with a web app. With `css: "error"` they stop the build instead. A Vite plugin with `enforce: "pre"` can turn CSS into JavaScript before either happens.

NativeWind and Uniwind do not work yet, because their compilers only exist as Metro transformers.

## Monorepos and pnpm

Both work without setup. React, React Native and Expo always come from the app, so that a package next to it cannot bring a second copy. If another package must only exist once, add it:

```ts
viteNative({ singletons: ["@tanstack/react-query"] });
```

## Environment variables

`.env` and `.env.local` are read from the app and from up to two folders above it. Variables that start with `EXPO_PUBLIC_`, `PUBLIC_` or `VITE_` become part of the bundle, as `process.env.NAME` and `import.meta.env.NAME`.

## Debugging

In the terminal of `vite-native dev`:

| Key | |
|---|---|
| `a`, `i` | Opens the app on the first Android device or iOS simulator that has it. Without Expo, it also builds the app |
| `j` | Opens React Native DevTools, as the dev menu does |
| `r` | Reloads the app |
| `d` | Opens the dev menu |
| `c` | Clears the screen |
| `q` | Quits |

If the very first load on iOS fails with a syntax error, `r` does nothing, because React Native only listens for it once a bundle has loaded. Press Reload on the error screen or ⌘R.

A click on a stack frame opens the file in the editor named by `REACT_EDITOR`, `VISUAL` or `EDITOR`.

## Publishing updates

`eas update` and `expo export` always bundle with Metro. Export the update first, and tell EAS to publish that. The folder is `dist`, unless you set `--output-dir` for the first command and `--input-dir` for the second:

```bash
npx vite-native export
eas update --skip-bundler
```

Exported updates were tested with `expo-updates` and a local update server, on an iOS simulator and an Android emulator. Publishing them through EAS was not.
