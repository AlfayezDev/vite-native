import { type SourceMapInput } from "@jridgewell/remapping";
import { TraceMap } from "@jridgewell/trace-mapping";
import type { DevEnvironment } from "vite";
import type { HmrPatchModule, SymbolicateInputFrame, SymbolicateOutputFrame } from "../types/protocol.js";
import type { ResolvedNativeOptions } from "./adapter.js";
import type { DiscoveredAsset } from "./assets.js";
import { DevModuleDiskCache } from "./dev-cache.js";
import { type NativeResolverContext, VIRTUAL_EMPTY } from "./resolve.js";
export { VIRTUAL_EMPTY };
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
        id: string;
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
/**
 * Rewrites static ES dynamic `import("...")` expressions into Hermes-compatible `Promise.resolve().then(...)`
 * backed by `require("...")` so Hermes never throws `SyntaxError: Invalid expression encountered` in dev
 * and `extractStaticRequires` automatically pulls dynamically imported modules into the dev graph.
 */
export declare function rewriteDynamicImportsForHermes(code: string, filename: string, projectRoot?: string): string;
/**
 * Collects string-literal `require("...")` specifiers that appear inside a `try { ... }` block
 * so dev bundling emits a runtime-throwing optional module stub (matching Metro & Rolldown)
 * instead of failing the whole bundle when an optional peer is absent.
 */
export declare function findTryGuardedRequires(code: string, filename: string, projectRoot?: string): Set<string>;
/**
 * Hermes dev module registry + React Fast Refresh boundary runtime (zero `metro-runtime`).
 * Supports both React Fast Refresh (`globalThis.__ReactRefresh`) and `import.meta.hot.accept`/`dispose`.
 */
export declare function devRuntimePrelude(dev: boolean, entryId: string, useReactFastRefresh: boolean): string;
export declare function patchEsbuildCopyPropsForHermes(code: string): string;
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
    private patchSeq;
    constructor(options: ResolvedNativeOptions, env: DevEnvironment, resolveCtx: NativeResolverContext, extraDefine?: Record<string, string>, alias?: Readonly<Record<string, string>>);
    get assets(): Map<string, DiscoveredAsset>;
    flushCache(): void;
    private resolveDep;
    private matchesIdFilter;
    private extractHookCode;
    private createHookContext;
    private runPluginLoad;
    private runPluginTransform;
    private readonly verifiedTargets;
    private isCachedTargetValid;
    private recordResolvedDirs;
    private resolveDepsFromCache;
    private compileModule;
    private getRawMap;
    private getTraceMap;
    private unrecordEdges;
    private recordEdges;
    private ensureGraph;
    buildBundle(entryOverride?: string): Promise<DevBundleOutput>;
    handleFileEvent(event: "change" | "add" | "unlink", changedFile: string): Promise<HmrPatchResult | null>;
    symbolicate(frames: readonly SymbolicateInputFrame[]): SymbolicateOutputFrame[];
}
