# Getting started

You need Node 22, Vite 8 and React Native 0.84 (Expo 56), or later versions. Older versions of React Native stop with an error, because their Hermes cannot run classes or private fields and `vite-native` leaves both in the bundle.

```bash
npm install --save-dev @alfayez-dev/vite-native vite
```

The package called just `vite-native` is somebody else's. Install this one before you run `npx vite-native`, or npx downloads the other.

pnpm stops until you allow the install script of esbuild, which this package uses. Run `pnpm approve-builds` for that.

React Native's own files have Flow types, which `@babel/core` removes. Expo and React Native's template already have it installed.

## Expo

Add the plugin to `app.json`:

```json
{
  "expo": {
    "plugins": ["@alfayez-dev/vite-native"]
  }
}
```

`npx expo prebuild` then makes two edits:

- `android/app/build.gradle` gets a `cliFile` and `bundleCommand = "bundle"` in its `react { ... }` block, so Gradle bundles with `vite-native`.
- `ios/.xcode.env.local` gets `CLI_PATH` and `BUNDLE_COMMAND`, which do the same for Xcode.

Both also load a small hook that lists the assets for `expo-updates`, which would otherwise start Metro for it. Gradle bundles again on every release build, because it cannot tell when the settings of `vite-native` changed. No Kotlin, Swift or Podfile is touched.

EAS Build runs `prebuild` itself, so it should not need more than this. It has not been tested yet.

To go back to Metro, set the plugin's `enabled` option to `false` and run `prebuild` again:

```json
["@alfayez-dev/vite-native", { "enabled": false }]
```

Now run the app:

```bash
npx vite-native android   # or ios: starts the dev server, then builds and opens the app
npx vite-native dev       # only the dev server
```

`dev` prints an `exp://` address for development builds. Expo Go should open it too, but that has not been tested.

## React Native without Expo

```bash
npx vite-native init
npx vite-native android   # or ios
```

`init` makes the same two edits as the Expo plugin. With `--vite-config` it also creates a `vite.config.ts`.

React Native's own CLI gets two more commands:

```bash
npx react-native vite-start --port 8081
npx react-native vite-bundle --platform ios --dev false --bundle-output ios/main.jsbundle --assets-dest ios
```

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
