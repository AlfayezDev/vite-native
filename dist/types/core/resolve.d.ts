import type { Plugin } from "vite";
import type { NativePlatform, ResolvedNativeOptions } from "./adapter.js";
import { type DiscoveredAsset } from "./assets.js";
export declare const VIRTUAL_ENTRY = "\0vite-native:entry";
export declare const VIRTUAL_EMPTY = "\0vite-native:empty";
export declare const VIRTUAL_ASSET_PREFIX = "\0vite-native:asset:";
export declare const realOr: (path: string) => string;
export declare const isInPackage: (moduleName: string, name: string) => boolean;
export declare function platformExtensions(platform: NativePlatform, extra?: readonly string[]): readonly string[];
export declare function esmStubSource(name: string, message?: string): string;
type DirEntryKind = "file" | "link" | "other";
type DirCache = Map<string, Map<string, DirEntryKind> | null>;
export declare function resolveWithPlatformExtensions(basePath: string, platform: NativePlatform, importer?: string, dirCache?: DirCache, realPathOf?: (p: string) => string, extraExts?: readonly string[]): string | undefined;
/** Keeps the query a plugin loads by (`logo.svg?react`), and drops it from scripts, JSON and CSS. */
export declare function stripScriptQuery(id: string): string;
export type NativeResolverContext = {
    readonly assets: Map<string, DiscoveredAsset>;
    readonly assetExtensions: ReadonlySet<string>;
    invalidateCaches(): void;
};
export declare function createNativeResolvePlugin(options: ResolvedNativeOptions, alias?: Readonly<Record<string, string>>, 
/** Plugins from `vite.config` that also resolve imports, which may give each importer another answer. */
otherResolvers?: {
    before: boolean;
    after: boolean;
}): {
    plugin: Plugin;
    context: NativeResolverContext;
};
export {};
