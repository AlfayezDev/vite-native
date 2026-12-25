import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import type { NativeLoadResult } from "../types/rolldown.js";
import type { UserViteNativeConfig } from "./options.js";
export type NativePlatform = "ios" | "android";
export type BabelPluginSpec = string | [string, Record<string, unknown>];
export type WorkletsOption = boolean | "auto" | {
    enabled?: boolean | "auto";
    /** Paths or code of more files that have worklets. */
    include?: readonly RegExp[];
    /** Runs the plugin on every file outside of `node_modules`, which is slower. */
    all?: boolean;
};
export type BabelOptions = {
    plugins?: readonly BabelPluginSpec[];
    /** Paths or code of the files to run `plugins` on (default: everything outside of `node_modules`). */
    include?: readonly RegExp[];
    exclude?: readonly RegExp[];
};
export type ViteNativeOptions = {
    /** The folder of the app (default: Vite's `root`, or the current folder). */
    root?: string;
    platform: NativePlatform;
    /** The value of `__DEV__` (default `false`). */
    dev?: boolean;
    /** The entry file, relative to `root` (default: the one that Expo or React Native's CLI would use). */
    entryFile?: string;
    /** More file extensions to treat as assets, such as `".glsl"`. `"!.svg"` removes a built-in one. */
    assetExtensions?: readonly string[];
    /** Imports only what is used from `react-native`, instead of everything it exports (default `!dev`). */
    treeShakeReactNativeImports?: boolean;
    /** Most threads that may run Babel at once (default: up to 4, depending on the cores). */
    maxWorkers?: number;
    /** React Fast Refresh in development (default `true`). */
    fastRefresh?: boolean;
    /** The Babel plugin of Worklets or Reanimated. `"auto"` (default) runs it when one of them is installed. */
    worklets?: WorkletsOption;
    /** React Compiler, or its options. `"auto"` (default) follows `experiments.reactCompiler` in the app config. */
    reactCompiler?: boolean | "auto" | Record<string, unknown>;
    /** Babel plugins that a library of the app needs. */
    babel?: BabelOptions;
    /** The folder of the `expo-router` routes, relative to `root` (default: from the app config, `app` or `src/app`). */
    routerRoot?: string;
    /** Whether `expo-router` loads all routes at once, or each when it is opened (default `"sync"`). */
    routerImportMode?: "sync" | "lazy";
    /** What to do with `.css` imports that no plugin handles (default `"ignore"`). */
    css?: "ignore" | "error";
    /** Packages to leave out. Using one throws an error in the app. */
    stubbedPackages?: readonly string[];
    /** Files to leave out, by absolute path. */
    stubbedFiles?: readonly string[];
    /** Folders to leave out, by absolute path. */
    stubbedDirectories?: readonly string[];
    /** Packages that must only exist once, so everything gets the copy of the app. React and Expo always are. */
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
    /** More variables for `process.env` and `import.meta.env`. */
    env?: Record<string, string>;
    /** The folder of the caches (default `<root>/.vite-native/cache`). */
    cacheDir?: string;
    /** Ignores what earlier builds cached. */
    resetCache?: boolean;
    /**
     * Load `resolve.alias`, `define`, plugins and `viteNative(...)` options from `vite.config.*` (default `true`),
     * or the ones to use instead of loading it.
     */
    loadViteConfig?: boolean | Partial<UserViteNativeConfig>;
    /** The framework of the app (default: React, with React Native or Expo). */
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
    babel?: BabelOptions;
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
    /** The IDs of all modules in the app right now. */
    hasModule(id: string): boolean;
    /** Compiles a module again, which can be a virtual one. */
    invalidate(id: string): void;
    moduleIds(): Iterable<string>;
};
export type DevMiddlewareContext = {
    root: string;
    port: number;
    platforms: readonly NativePlatform[];
    entryFor(platform: NativePlatform): string;
};
/** Lets another framework than React use the bundler and the dev server, as `expo-svelte` does. */
export interface NativeFrameworkAdapter {
    readonly name: string;
    /** Anything that changes how the adapter compiles a file, such as its settings, so that the dev cache is not reused. */
    readonly cacheKey?: string;
    /**
     * Whether release builds leave out unused modules of packages that list their files with side effects in `package.json`.
     * By default they run them, like Metro.
     */
    readonly trustsSideEffects?: boolean;
    /** The framework's own file extensions, such as `.svelte`. */
    extensions?(platform: NativePlatform): readonly string[];
    /** The code that starts the app. */
    virtualEntry(options: ResolvedNativeOptions): string;
    /** The file to use for `react-native/Libraries/Utilities/HMRClient` in development. */
    hmrClientPath?(options: ResolvedNativeOptions): string | undefined;
    /** Without it, an edit runs modules again up to the ones that call `import.meta.hot.accept`. */
    useReactFastRefresh?(options: ResolvedNativeOptions): boolean;
    /** Runs before anything else resolves an import. */
    resolveId?(source: string, importer: string | undefined, options: ResolvedNativeOptions): string | null | undefined | Promise<string | null | undefined>;
    /**
     * Another file to use instead of the one an import was resolved to, such as the framework's own renderer.
     * It also gets what `resolveId` returned, but no virtual modules or assets. Throw to refuse the import.
     */
    resolveFile?(file: string, importer: string | undefined, options: ResolvedNativeOptions): string | null | undefined;
    /** The error of a package or file that `stubbedPackages`, `stubbedFiles` or `stubbedDirectories` left out. */
    stubMessage?(name: string, options: ResolvedNativeOptions): string;
    /** Loads the virtual modules that `resolveId` returned. */
    load?(id: string, options: ResolvedNativeOptions): NativeLoadResult | null | undefined | Promise<NativeLoadResult | null | undefined>;
    /** They get code that may still have TypeScript and JSX, but no Flow types. */
    transformPlugins?(options: ResolvedNativeOptions): Plugin[];
    /** Answers requests before the dev server does. */
    configureDevMiddleware?(ctx: DevMiddlewareContext): ((req: IncomingMessage, res: ServerResponse, next: () => void) => void | Promise<void>) | undefined;
    /** For virtual modules that depend on files, such as a table of routes. */
    onFileEvent?(event: "change" | "add" | "unlink", absFilePath: string, options: ResolvedNativeOptions, ctx: WatchInvalidationContext): void;
    /** Called when files were added or deleted. */
    invalidateCaches?(): void;
}
