import type { SourceMapInput } from "@jridgewell/remapping";
export type BabelTransformOptions = {
    envName?: string;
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
/** As Metro does. Plugins leave debugging data in the output, such as local file paths, unless this is a release name. */
export declare const babelEnvName: (dev: boolean) => string;
/** As Vite and Expo do, for config files and plugins that read it. */
export declare function setDefaultNodeEnv(dev: boolean): void;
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
