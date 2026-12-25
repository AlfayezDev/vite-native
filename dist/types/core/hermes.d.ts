import type { Plugin, ResolvedConfig } from "vite";
import type { NativePlatform, ViteNativeOptions } from "./adapter.js";
import { type DiscoveredAsset } from "./assets.js";
import { type TransformStats } from "./transform.js";
export type NativeBuildOptions = ViteNativeOptions & {
    outDir?: string;
    bundleOutput?: string;
    sourcemapOutput?: string;
    assetsDest?: string;
    /** iOS Xcode asset catalog directory (`--asset-catalog-dest`). */
    assetCatalogDest?: string;
    bytecode?: boolean;
    minify?: boolean;
    keepJs?: boolean;
    report?: boolean;
    /**
     * Whether the bundle and its source map get a debug ID, which Sentry matches them by. `"auto"` (default) adds it to
     * release builds of apps with `@sentry/react-native`.
     */
    debugId?: boolean | "auto" | string;
    plugins?: readonly Plugin[];
    /** The config of a running `vite build`, whose plugins also apply to the native bundle. */
    viteConfig?: ResolvedConfig;
    alias?: Record<string, string>;
};
export type NativeBuildResult = {
    platform: NativePlatform;
    bundlePath: string;
    sourcemapPath: string;
    assetsDir: string;
    manifestPath: string;
    reportPath?: string;
    debugId?: string;
    jsBytes: number;
    hbcBytes: number;
    moduleCount: number;
    assetCount: number;
    bundleMs: number;
    hermescMs: number;
    totalMs: number;
    transformStats: TransformStats;
    discoveredAssets: readonly DiscoveredAsset[];
    modules: readonly {
        id: string;
        renderedLength: number;
    }[];
};
/** Looks from React Native first, because bytecode only runs in the Hermes version it was compiled for. */
export declare function findHermesc(projectRoot: string): string;
export declare function compileToHermesBytecode(params: {
    projectRoot: string;
    jsPath: string;
    jsMapJson: string | undefined;
    hbcPath: string;
    hbcMapPath: string;
    optimize: boolean;
    debugId?: string;
}): {
    hermescMs: number;
    hbcBytes: number;
};
export declare function buildNativeBundle(input: NativeBuildOptions): Promise<NativeBuildResult>;
