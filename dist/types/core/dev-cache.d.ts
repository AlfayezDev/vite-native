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
    /** The maps have a file of their own, which is only read for an error or a debugger. */
    getRawMap(id: string): SourceMapInput | null;
    getByStat(id: string, mtimeMs: number, size: number): CachedDevModuleEntry | undefined;
    /** For files that `getByStat` misses although they are the same, as after a `git checkout`. */
    getByHash(id: string, hash: string, mtimeMs: number, size: number): CachedDevModuleEntry | undefined;
    set(id: string, entry: CachedDevModuleEntry, rawMap: SourceMapInput | null): void;
    delete(id: string): void;
    private serializeEntries;
    private serializeMaps;
    private pruneStaleFiles;
    scheduleFlush(): void;
    /** For a server that closes, which cannot wait for `scheduleFlush`. */
    flushSync(): void;
}
