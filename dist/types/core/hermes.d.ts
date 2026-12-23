import type { Plugin } from "vite";
import type { NativePlatform, ViteNativeOptions } from "./adapter.js";
import { type DiscoveredAsset } from "./assets.js";
import { type TransformStats } from "./transform.js";
export type NativeBuildOptions = ViteNativeOptions & {
    outDir?: string;
    bundleOutput?: string;
    sourcemapOutput?: string;
    assetsDest?: string;
    bytecode?: boolean;
    minify?: boolean;
    keepJs?: boolean;
    report?: boolean;
    plugins?: readonly Plugin[];
    alias?: Record<string, string>;
};
export type NativeBuildResult = {
    platform: NativePlatform;
    bundlePath: string;
    sourcemapPath: string;
    assetsDir: string;
    manifestPath: string;
    reportPath?: string;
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
}): {
    hermescMs: number;
    hbcBytes: number;
};
export declare function patchRolldownCopyPropsForHermes(code: string): string;
export declare function buildNativeBundle(input: NativeBuildOptions): Promise<NativeBuildResult>;
