import type { NativePlatform, ResolvedNativeOptions } from "../core/adapter.js";
export type ResolvedAppEntry = {
    kind: "file";
    path: string;
    mainModuleName: string;
} | {
    kind: "expo-app-entry";
    appComponentPath: string;
    mainModuleName: string;
};
/**
 * Resolves the React Native / Expo entry file matching `@expo/config/paths` and RN CLI order:
 * explicit `entryFile` -> `package.json` `main` -> `index.<platform>` -> `index.native` -> `index`.
 * Detects `expo/AppEntry` and maps directly to `<root>/App` so strict pnpm / monorepo layouts never break `../../App`.
 */
export declare function resolveAppEntry(root: string, platform: NativePlatform, explicitEntry?: string): ResolvedAppEntry;
/**
 * Generates the virtual React Native entry module:
 * 1. `@react-native/js-polyfills` (console + error-guard)
 * 2. `react-native/Libraries/Core/InitializeCore.js` (installs timers, fetch, LogBox, AppRegistry, `global.__ReactRefresh`)
 * 3. Expo runtime polyfills when installed (`expo/virtual/streams.js` for `ReadableStream`, `expo/build/winter`)
 * 4. User app entry (`index.js`, `expo-router/entry`, or pnpm-safe `expo/AppEntry`)
 */
export declare function generateReactNativeVirtualEntry(options: ResolvedNativeOptions): string;
export declare function resolveMainModuleName(root: string, platform: NativePlatform, explicitEntry?: string): string;
export declare function resolvePackageRootSafe(projectRoot: string, pkgName: string): string | undefined;
