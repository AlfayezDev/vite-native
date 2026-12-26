# Getting started

You need Node 22, Vite 8 and React Native 0.84 (Expo 56), or later versions. Older versions of React Native stop with an error, because their Hermes cannot run classes or private fields and `vite-native` leaves both in the bundle.

```bash
npm install --save-dev @alfayez-dev/vite-native vite
```

The package called just `vite-native` is somebody else's. Install this one before you run `npx vite-native`, or npx downloads the other.

pnpm stops until you allow the install script of esbuild, which this package uses. Run `pnpm approve-builds` for that.

React Native's own files have Flow types, which `@babel/core` removes. Expo and React Native's template already have it installed.

## Expo

```bash
npx vite-native init
npx expo prebuild
```

`init` changes four files:

- `app.json` gets the plugin. If you have an `app.config.ts`, add `"@alfayez-dev/vite-native"` to `plugins` there yourself.
- In `package.json`, scripts with `expo start` and `expo run:android` or `run:ios` become `vite-native dev`, `android` and `ios`. It leaves a script alone if a flag has no counterpart, such as `--tunnel`, and lists those that still use Metro.
- `metro.config.js` stops Metro from bundling Android and iOS by accident. [Keeping Metro for web](./guides.md#keeping-metro-for-web) says why.
- `.gitignore` gets `.vite-native/`, the folder of the caches.

`prebuild` then runs the plugin, which makes two edits:

- `android/app/build.gradle` gets a `cliFile` and `bundleCommand = "bundle"` in its `react { ... }` block, so Gradle bundles with `vite-native`.
- `ios/.xcode.env.local` gets `CLI_PATH` and `BUNDLE_COMMAND`, which do the same for Xcode.

Both also load a small hook that lists the assets for `expo-updates`, which would otherwise start Metro for it. Gradle bundles again on every release build, because it cannot tell when the settings of `vite-native` changed. No Kotlin, Swift or Podfile is touched.

EAS Build runs `prebuild` itself, so it should not need more than this. It has not been tested yet. Before every build it also bundles with Metro, which Gradle and Xcode then ignore. Set `EAS_BUILD_DISABLE_BUNDLE_JAVASCRIPT_STEP` to `"1"` under `env` in `eas.json` to save that time.

To go back to Metro, undo the changes to `package.json` and `metro.config.js`, set the plugin's `enabled` option to `false` and run `prebuild` again:

```json
["@alfayez-dev/vite-native", { "enabled": false }]
```

Now run the app:

```bash
npm run android           # or ios: starts the dev server, then builds and opens the app
npm start                 # only the dev server
```

If the dev server is already running in another terminal, `npm run android` and `ios` use that one.

`npm start` prints a QR code, which opens the app on a phone in the same network, and `a` or `i` opens it on Android or in the iOS simulator. That needs [`expo-dev-client`](https://docs.expo.dev/develop/development-builds/introduction/). Without it, both are for Expo Go.

If the phone cannot connect:

- It has to be in the same network. There is no `--tunnel`.
- A firewall may block port 8081. Windows asks about it when the server starts for the first time, and on Linux with `ufw` you can run `sudo ufw allow 8081/tcp`.
- If the address under the QR code is the wrong one, for example that of a VPN, set `REACT_NATIVE_PACKAGER_HOSTNAME` to the right one.

## React Native without Expo

```bash
npx vite-native init
npx vite-native android   # or ios
```

`init` makes the same two edits as the Expo plugin. With `--vite-config` it also creates a `vite.config.ts`.

It also replaces `start` and `bundle` of React Native's CLI in `react-native.config.js`, so your scripts can stay as they are:

```js
const { commands } = require("@alfayez-dev/vite-native/commands");

module.exports = { commands };
```

Without that file, the same two commands are there as `react-native vite-start` and `vite-bundle`.

### Editing the native projects yourself

In `android/app/build.gradle`, inside `react { ... }`:

```groovy
cliFile = new File(new File(["node", "--print", "require.resolve('@alfayez-dev/vite-native/package.json')"].execute(null, rootDir).text.trim()).getParentFile(), "dist/node/cli.js")
bundleCommand = "bundle"
```

In `ios/.xcode.env.local`:

```bash
export CLI_PATH="$("$NODE_BINARY" --print "require('path').join(require('path').dirname(require.resolve('@alfayez-dev/vite-native/package.json')), 'dist/node/cli.js')")"
export BUNDLE_COMMAND="bundle"
```

Gradle and Xcode run `hermesc` themselves, so `vite-native bundle` gives them JavaScript. It only writes bytecode with `--bytecode`, or when the output file ends with `.hbc`.

## With a web app

Add the plugin to the `vite.config.ts` that you have:

```ts
import { defineConfig } from "vite";
import { viteNative } from "@alfayez-dev/vite-native/vite";

export default defineConfig({
  resolve: { alias: { "@": "/src" } },
  plugins: [viteNative()],
});
```

`vite dev` now serves the web app on port 5173 and the native app on 8081. Release builds read the same file, so aliases, `define` and plugins apply everywhere.

If you want a single port, use `viteNative({ port: "shared" })`. Browsers get the web app there, and Expo gets the native one.

## Checking your setup

`npx vite-native doctor` checks the versions, the entry file and both native projects. If you still have a `metro.config.js`, it also points out settings that need to move. [Moving from Metro](./guides.md#moving-from-metro) lists them all.
