import { type SourceMapInput } from "@jridgewell/remapping";
import { TraceMap } from "@jridgewell/trace-mapping";
import type { DevEnvironment } from "vite";
import type { HmrPatchModule, SymbolicateInputFrame, SymbolicateOutputFrame } from "../types/protocol.js";
import type { ResolvedNativeOptions } from "./adapter.js";
import { type DiscoveredAsset } from "./assets.js";
import { DevModuleDiskCache } from "./dev-cache.js";
import { type NativeResolverContext, VIRTUAL_EMPTY } from "./resolve.js";
export { VIRTUAL_EMPTY };
export declare const HMR_PATH = "/__vite_native_hmr";
export type CompiledDevModule = {
    id: string;
    code: string;
    deps: Record<string, string>;
    map: TraceMap | null;
    rawMap: SourceMapInput | null;
    lineCount: number;
};
export type DevBundleOutput = {
    code: string;
    map: string;
    moduleCount: number;
    buildMs: number;
    lineTable: Array<{
        mod: CompiledDevModule;
        startLine: number;
        endLine: number;
    }>;
};
export type HmrPatchResult = {
    modules: HmrPatchModule[];
    changedIds: string[];
    inverseDeps: Record<string, string[]>;
    changeId: string;
    elapsedMs: number;
};
export declare function extractStaticRequires(code: string): string[];
/** Hermes has no `import()`. A `require` also gets the module into the bundle, through `extractStaticRequires`. */
export declare function rewriteDynamicImportsForHermes(code: string, filename: string, projectRoot?: string): string;
/** Packages load optional dependencies in a `try`. As in Metro, a missing one only throws when it is loaded. */
export declare function findTryGuardedRequires(code: string, filename: string, projectRoot?: string): Set<string>;
/** The start of a development bundle: the module registry, Fast Refresh and `import.meta.hot`. */
export declare function devRuntimePrelude(dev: boolean, entryId: string, useReactFastRefresh: boolean): string;
/** Whether esbuild renamed a function or class, such as `inspect` to `inspect2` when an outer scope has that name too. */
export declare function hasRenamedFunction(output: string, source: string): boolean;
export declare class NativeDevBundler {
    readonly options: ResolvedNativeOptions;
    readonly diskCache: DevModuleDiskCache;
    private readonly env;
    private readonly resolveCtx;
    private readonly modules;
    private readonly importers;
    private lastBundle;
    private lastEntryId;
    private bundleDirty;
    private inFlightBuild;
    private readonly define;
    private readonly activePlugins;
    private readonly hasCustomFileLoadPlugins;
    private readonly hasUserResolvers;
    private patchSeq;
    constructor(options: ResolvedNativeOptions, env: DevEnvironment, resolveCtx: NativeResolverContext, extraDefine?: Record<string, string>, alias?: Readonly<Record<string, string>>, configFiles?: readonly string[]);
    get assets(): Map<string, DiscoveredAsset>;
    flushCache(): void;
    private resolveDep;
    private extractHookCode;
    private createHookContext;
    /** Runs a hook of a plugin. Its errors say which file they are about, as in Rollup. */
    private callHook;
    private runPluginLoad;
    private runPluginTransform;
    private readonly verifiedTargets;
    /** Files registered with `this.addWatchFile()` -> the modules built from them. */
    private readonly watchedBy;
    /** Modules built from more than their own file, which is all that the disk cache compares. */
    private readonly watchers;
    /** Re-reads the images and fonts stored next to `abs`, and returns the modules to rebuild. */
    private refreshAssets;
    private isCachedTargetValid;
    private recordResolvedDirs;
    private resolveDepsFromCache;
    private compileModule;
    private getRawMap;
    private getTraceMap;
    private unrecordEdges;
    private recordEdges;
    /** Compiles everything that `roots` need, and adds the new modules to `compiled`, also when one of them fails. */
    private ensureGraph;
    /**
     * Modules whose file changed since they last compiled. A failed compile keeps them here, so a reload reports
     * the error instead of running the old code, and the next file event tries them again.
     */
    private readonly stale;
    /** Whether the last update failed. */
    private showsError;
    private compileStale;
    buildBundle(entryOverride?: string): Promise<DevBundleOutput>;
    private isSourceFile;
    handleFileEvent(event: "change" | "add" | "unlink", changedFile: string): Promise<HmrPatchResult | null>;
    /** Fast Refresh revisions by URL path, so frames keep mapping to the code that was running. */
    private readonly patched;
    private recordPatch;
    /** The source map for a Fast Refresh revision; the function wrapper adds one line above the module. */
    getPatchMap(path: string): string | null;
    /** Finds the module a generated position belongs to, and the line inside it. */
    private locate;
    symbolicate(frames: readonly SymbolicateInputFrame[]): SymbolicateOutputFrame[];
}
