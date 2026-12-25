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
 * Looks where Expo and React Native's CLI do: `entryFile`, then `main` in `package.json`, then `index`.
 * `expo/AppEntry` imports `../../App`, which strict pnpm puts elsewhere, so that one leads to the app's own `App`.
 */
export declare function resolveAppEntry(root: string, platform: NativePlatform, explicitEntry?: string): ResolvedAppEntry;
/** Metro runs these polyfills before the app's own entry. */
export declare function generateReactNativeVirtualEntry(options: ResolvedNativeOptions): string;
export declare function resolveMainModuleName(root: string, platform: NativePlatform, explicitEntry?: string): string;
