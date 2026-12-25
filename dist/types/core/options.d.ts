import type { AliasOptions, Plugin } from "vite";
import type { ResolvedNativeOptions, ViteNativeOptions } from "./adapter.js";
export type UserViteNativeConfig = Partial<Pick<ViteNativeOptions, "entryFile" | "assetExtensions" | "treeShakeReactNativeImports" | "maxWorkers" | "fastRefresh" | "worklets" | "reactCompiler" | "babel" | "routerRoot" | "routerImportMode" | "css" | "stubbedPackages" | "stubbedFiles" | "stubbedDirectories" | "singletons" | "resolve" | "adapter">> & {
    alias: Record<string, string>;
    define: Record<string, string>;
    /** The plugins of `vite.config`, without `viteNative()` and web-only ones. */
    plugins?: Plugin[];
    /** `vite.config` and the local files it imports. */
    configFiles?: string[];
};
declare const SHARED_OPTION_KEYS: readonly ["entryFile", "assetExtensions", "treeShakeReactNativeImports", "maxWorkers", "fastRefresh", "worklets", "reactCompiler", "babel", "routerRoot", "routerImportMode", "css", "stubbedPackages", "stubbedFiles", "stubbedDirectories", "singletons", "resolve", "adapter"];
type SharedKey = (typeof SHARED_OPTION_KEYS)[number];
type SharedOptions = Pick<UserViteNativeConfig, SharedKey>;
/** In Bun, Vite cannot capture stack traces once `@babel/core` has set `Error.prepareStackTrace`. */
export declare function withViteSafeErrorCapture<T>(fn: () => Promise<T>): Promise<T>;
export declare function loadVite(root: string): Promise<typeof import("vite")>;
export declare function mergeUserViteConfig<T extends Partial<SharedOptions>>(input: T, userConfig: Partial<SharedOptions>): T & SharedOptions;
export declare function buildNativeDefines(options: Pick<ResolvedNativeOptions, "babelPreset" | "dev" | "platform" | "publicEnv">, extraDefine?: Readonly<Record<string, string>>): Record<string, string>;
/** The aliases of a Vite config that native code can use too. */
export declare function readAlias(alias: AliasOptions | undefined): Record<string, string>;
export declare function readDefine(define: Record<string, unknown> | undefined): Record<string, string>;
export declare function readUserConfig(loadViteConfig: ViteNativeOptions["loadViteConfig"], root: string, command: "serve" | "build"): Promise<UserViteNativeConfig>;
/** Before 0.84, React Native's Hermes had no classes or private fields, and could not run this output. */
export declare function readReactNativeVersion(root: string): string | undefined;
export declare function resolveNativeOptions(options: ViteNativeOptions): ResolvedNativeOptions;
export {};
