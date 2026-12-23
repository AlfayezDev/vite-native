import type { SourceMapInput } from "@jridgewell/remapping";
export type BabelTransformOptions = {
    filename?: string;
    babelrc?: boolean;
    configFile?: boolean;
    compact?: boolean | "auto";
    sourceMaps?: boolean;
    parserOpts?: {
        plugins?: unknown[];
    };
    plugins?: unknown[];
};
export type BabelFileResult = {
    code?: string | null;
    map?: unknown;
};
export type CachedTransform = {
    code: string;
    map: SourceMapInput | null;
};
export declare function sha256Short(...parts: string[]): string;
export declare function readDiskCache(dir: string, key: string, reset: boolean): CachedTransform | undefined;
export declare function writeDiskCache(dir: string, key: string, entry: CachedTransform): void;
export declare function composeMaps(maps: readonly (SourceMapInput | null | undefined)[]): SourceMapInput | null;
export declare function createBabelPluginResolver(projectRoot: string): (name: string) => string | undefined;
type BabelTransformSyncFn = (code: string, opts?: BabelTransformOptions) => BabelFileResult | null;
export declare function loadBabelTransformSync(projectRoot: string): BabelTransformSyncFn;
export declare function runBabelTransform(projectRoot: string, code: string, opts: BabelTransformOptions): BabelFileResult | null;
export {};
