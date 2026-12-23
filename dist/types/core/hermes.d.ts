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
     * Inject TC39 / Sentry `_sentryDebugIds` + source-map `debugId` UUID into release bundles.
     * `"auto"` (default) enables it automatically in release builds when `@sentry/react-native` is installed.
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
/**
 * Locates the version-matched `hermesc` binary by resolving `hermes-compiler` through `react-native` first
 * (matching `react-native-xcode.sh` so bytecode version always matches the app's Hermes VM).
 */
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
export declare function patchRolldownCopyPropsForHermes(code: string): string;
export declare function buildNativeBundle(input: NativeBuildOptions): Promise<NativeBuildResult>;
