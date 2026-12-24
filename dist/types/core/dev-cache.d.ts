import type { SourceMapInput } from "@jridgewell/remapping";
import type { ResolvedNativeOptions } from "./adapter.js";
export type CachedDevModuleEntry = {
    mtimeMs: number;
    size: number;
    hash: string;
    code: string;
    lineCount: number;
    specs: string[];
    optionalSpecs: string[];
    /** The ones that only `require` loads. */
    requiredSpecs: string[];
    /** Non-virtual resolved targets for `node_modules` files (virtual/asset targets are always re-resolved). */
    resolvedDeps?: Record<string, string>;
};
export declare function hashContent(content: string): string;
export declare function computeDevCacheFingerprint(params: {
    options: ResolvedNativeOptions;
    define: Readonly<Record<string, string>>;
    alias: Readonly<Record<string, string>>;
    pluginNames: readonly string[];
    /** Local files imported by `vite.config`, such as a plugin of the app. */
    configFiles?: readonly string[];
}): string;
export declare function isDevDiskCacheEnabled(): boolean;
export declare class DevModuleDiskCache {
    readonly enabled: boolean;
    readonly cacheDir: string;
    readonly cachePath: string;
    readonly mapsPath: string;
    readonly fingerprint: string;
    private readonly platform;
    private entries;
    private dirMtimes;
    private readonly validDirs;
    private maps;
    private mapsLoaded;
    private dirty;
    private mapsDirty;
    private writeInFlight;
    private flushGen;
    private pendingWrite;
    private stats;
    constructor(params: {
        options: ResolvedNativeOptions;
        define: Readonly<Record<string, string>>;
        alias: Readonly<Record<string, string>>;
        pluginNames: readonly string[];
        configFiles?: readonly string[];
    });
    get hitCount(): number;
    get missCount(): number;
    private load;
    isDirUnchanged(dir: string): boolean;
    recordDir(dir: string): void;
    invalidateDirs(): void;
    private ensureMapsLoaded;
    /** Lazily loads source maps sidecar only when `/index.bundle.map` or `/symbolicate` needs them. */
    getRawMap(id: string): SourceMapInput | null;
    /** Fast stat-based lookup: zero `readFileSync` when `(mtimeMs, size)` match. */
    getByStat(id: string, mtimeMs: number, size: number): CachedDevModuleEntry | undefined;
    /** Content-hash fallback when mtime drifted (e.g. git checkout) or a custom `load` hook ran. */
    getByHash(id: string, hash: string, mtimeMs: number, size: number): CachedDevModuleEntry | undefined;
    set(id: string, entry: CachedDevModuleEntry, rawMap: SourceMapInput | null): void;
    delete(id: string): void;
    private serializeEntries;
    private serializeMaps;
    private pruneStaleFiles;
    /** Non-blocking atomic persist after a bundle completes. */
    scheduleFlush(): void;
    /** Synchronous atomic persist used on server shutdown so no cache update is lost. */
    flushSync(): void;
}
