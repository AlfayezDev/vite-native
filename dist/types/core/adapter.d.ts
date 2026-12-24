import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import type { NativeLoadResult } from "../types/rolldown.js";
import type { UserViteNativeConfig } from "./options.js";
export type NativePlatform = "ios" | "android";
export type BabelPluginSpec = string | [string, Record<string, unknown>];
export type WorkletsOption = boolean | "auto" | {
    enabled?: boolean | "auto";
    /** Extra regexes matching file paths or contents that must run the worklets/reanimated Babel plugin. */
    include?: readonly RegExp[];
    /** Run worklets plugin on every non-node_modules JS/TS file (slowest, guaranteed zero misses). */
    all?: boolean;
};
export type BabelEscapeHatch = {
    plugins?: readonly BabelPluginSpec[];
    /** File path or source regexes that should run `plugins`. Defaults to non-node_modules JS/TS files when `plugins` is set. */
    include?: readonly RegExp[];
    exclude?: readonly RegExp[];
};
export type ViteNativeOptions = {
    /** Project root (defaults to Vite `config.root` or `process.cwd()`). */
    root?: string;
    /** Target platform for single-platform builds. */
    platform: NativePlatform;
    /** Development mode (`__DEV__ = true`) vs production release (`__DEV__ = false`). */
    dev?: boolean;
    /** Explicit entry file path relative to `root` (defaults to auto-detected RN/Expo entry). */
    entryFile?: string;
    /** Additional file extensions treated as React Native static assets (e.g. `[".glsl"]`); `"!.svg"` removes a built-in one. */
    assetExtensions?: readonly string[];
    /** Rewrite `import { View, ... } from "react-native"` to deep subpaths in production bundles (default `!dev`). */
    treeShakeReactNativeImports?: boolean;
    /** Most threads that may run Babel at once (default: up to 4, depending on the cores). */
    maxWorkers?: number;
    /** React Fast Refresh in dev builds (default `true`). */
    fastRefresh?: boolean;
    /** Auto-detect and selectively run `react-native-worklets/plugin` or `react-native-reanimated/plugin` (default `"auto"`). */
    worklets?: WorkletsOption;
    /** Enable `babel-plugin-react-compiler` (`"auto"` reads `app.config` `experiments.reactCompiler`, default `"auto"`). */
    reactCompiler?: boolean | "auto" | Record<string, unknown>;
    /** Custom Babel plugin escape hatch for libraries that require Babel transforms. */
    babel?: BabelEscapeHatch;
    /** Override `expo-router` app directory relative to `root` (auto-detected from `app/` or `src/app/` or `app.config`). */
    routerRoot?: string;
    /** `expo-router` import mode: `"sync"` (default) or `"lazy"`. */
    routerImportMode?: "sync" | "lazy";
    /** How to handle `.css` imports on native when no CSS plugin handles them (default `"ignore"`). */
    css?: "ignore" | "error";
    /** Packages replaced with runtime-throwing stubs in native bundles. */
    stubbedPackages?: readonly string[];
    /** Absolute file paths replaced with runtime-throwing stubs. */
    stubbedFiles?: readonly string[];
    /** Absolute directory paths whose files are replaced with runtime-throwing stubs. */
    stubbedDirectories?: readonly string[];
    /** Package names pinned to resolve from `root/package.json` to avoid duplicates in monorepos. */
    singletons?: readonly string[];
    /** Which file of a package is used. The defaults are those of Metro. */
    resolve?: {
        /** Extra conditions for `exports` in `package.json`, like Metro's `resolver.unstable_conditionNames`. */
        conditions?: readonly string[];
        /** Fields of `package.json` that name the main file (default `["react-native", "browser", "main"]`). */
        mainFields?: readonly string[];
        /**
         * Whether to always read `exports` from the root of the package, and to apply `browser` maps after them, like
         * Metro's `resolver.unstable_resolveExportsFromPackageRoot` and `unstable_applyBrowserSpecAfterExports`
         * (default: what the installed version of Expo or React Native does).
         */
        exportsFromPackageRoot?: boolean;
        /**
         * Paths or package names to use for packages that are not installed, like Metro's `resolver.extraNodeModules`.
         * An `alias` also replaces the installed ones.
         */
        extraNodeModules?: Readonly<Record<string, string>>;
    };
    /** Additional public env variables exposed on `process.env` and `import.meta.env`. */
    env?: Record<string, string>;
    /** Persistent disk cache directory (defaults to `<root>/.vite-native/cache`). */
    cacheDir?: string;
    /** Disable reading/writing persistent transform caches (`--reset-cache`). */
    resetCache?: boolean;
    /**
     * Load `resolve.alias`, `define`, plugins and `viteNative(...)` options from `vite.config.*` (default `true`),
     * or the ones to use instead of loading it.
     */
    loadViteConfig?: boolean | Partial<UserViteNativeConfig>;
    /** Framework adapter (defaults to built-in React Native + Expo adapter). */
    adapter?: NativeFrameworkAdapter;
};
/** Expo replaces `"all"`, React Native those that are not imported, where `"react-native"` makes bundles smaller. */
export type InlinePlatform = "all" | "react-native" | "not-imported" | false;
export type ResolvedNativeOptions = {
    root: string;
    platform: NativePlatform;
    dev: boolean;
    entryFile?: string;
    assetExtensions: readonly string[];
    treeShakeReactNativeImports: boolean;
    maxWorkers: number;
    fastRefresh: boolean;
    worklets: WorkletsOption;
    reactCompiler: boolean | "auto" | Record<string, unknown>;
    babel?: BabelEscapeHatch;
    routerRoot?: string;
    routerImportMode: "sync" | "lazy";
    css: "ignore" | "error";
    stubbedPackages: readonly string[];
    stubbedFiles: readonly string[];
    stubbedDirectories: readonly string[];
    singletons: readonly string[];
    resolve: {
        conditions: readonly string[];
        mainFields: readonly string[];
        exportsFromPackageRoot: boolean;
        extraNodeModules: Readonly<Record<string, string>>;
    };
    /** In the order they are tried. Expo's Metro config and React Native's have different ones. */
    sourceExtensions: readonly string[];
    /** Which `Platform.OS` and `Platform.select()` are replaced, depending on what `Platform` was imported from. */
    inlinePlatform: InlinePlatform;
    /** The preset whose module semantics to follow. */
    babelPreset: "expo" | "react-native";
    publicEnv: Record<string, string>;
    cacheDir: string;
    resetCache: boolean;
    adapter: NativeFrameworkAdapter;
};
export type WatchInvalidationContext = {
    /** Currently loaded module IDs in the dev graph. */
    hasModule(id: string): boolean;
    /** Marks a module ID (including virtual IDs) to be recompiled on this file event. */
    invalidate(id: string): void;
    /** All currently loaded module IDs. */
    moduleIds(): Iterable<string>;
};
export type DevMiddlewareContext = {
    root: string;
    port: number;
    platforms: readonly NativePlatform[];
    entryFor(platform: NativePlatform): string;
};
/**
 * Extension seam allowing non-React frameworks (such as `expo-svelte`) to reuse the core
 * Vite 8 / Rolldown + Hermes bundler & dev server with custom compilation, virtual modules, and HMR.
 */
export interface NativeFrameworkAdapter {
    readonly name: string;
    /** Anything that changes how the adapter compiles a file, such as its settings, so that the dev cache is not reused. */
    readonly cacheKey?: string;
    /**
     * Whether release builds leave out unused modules of packages that list their files with side effects in `package.json`.
     * By default they run them, like Metro.
     */
    readonly trustsSideEffects?: boolean;
    /** Extra file extensions appended/prepended per platform tier (e.g. `.svelte`). */
    extensions?(platform: NativePlatform): readonly string[];
    /** Virtual entry source code loaded for `\0vite-native:entry`. */
    virtualEntry(options: ResolvedNativeOptions): string;
    /** Device-side HMR client file path replacing `react-native/Libraries/Utilities/HMRClient` in dev. */
    hmrClientPath?(options: ResolvedNativeOptions): string | undefined;
    /** Whether the dev runtime prelude should enable React Fast Refresh boundary semantics. */
    useReactFastRefresh?(options: ResolvedNativeOptions): boolean;
    /** Custom resolveId hook run inside the core native resolver. */
    resolveId?(source: string, importer: string | undefined, options: ResolvedNativeOptions): string | null | undefined | Promise<string | null | undefined>;
    /**
     * Another file to use instead of the one an import was resolved to, such as the framework's own renderer.
     * It also gets what `resolveId` returned, but no virtual modules or assets. Throw to refuse the import.
     */
    resolveFile?(file: string, importer: string | undefined, options: ResolvedNativeOptions): string | null | undefined;
    /** The error of a package or file that `stubbedPackages`, `stubbedFiles` or `stubbedDirectories` left out. */
    stubMessage?(name: string, options: ResolvedNativeOptions): string;
    /** Custom load hook for adapter-owned virtual module IDs. */
    load?(id: string, options: ResolvedNativeOptions): NativeLoadResult | null | undefined | Promise<NativeLoadResult | null | undefined>;
    /** Additional transform plugins (run between Flow/Codegen and Hermes compat). */
    transformPlugins?(options: ResolvedNativeOptions): Plugin[];
    /** Extra HTTP middleware mounted on the dev server (e.g. Expo Go manifest endpoint). */
    configureDevMiddleware?(ctx: DevMiddlewareContext): ((req: IncomingMessage, res: ServerResponse, next: () => void) => void | Promise<void>) | undefined;
    /** Called on file change/add/unlink so the adapter can invalidate virtual modules (e.g. `require.context`). */
    onFileEvent?(event: "change" | "add" | "unlink", absFilePath: string, options: ResolvedNativeOptions, ctx: WatchInvalidationContext): void;
    /** Clears any per-build caches inside the adapter when files change. */
    invalidateCaches?(): void;
}
