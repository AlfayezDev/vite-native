import type { NativePlatform } from "./adapter.js";
export declare const DEFAULT_ASSET_EXTENSIONS: ReadonlySet<string>;
export type DiscoveredAsset = {
    canonicalPath: string;
    name: string;
    type: string;
    httpServerLocation: string;
    /** Ascending, and parallel to `files`; holds 1 twice when both `icon.png` and `icon@1x.png` exist (as in Metro). */
    scales: number[];
    files: string[];
    hash: string;
    /** MD5 per file. `expo-asset` finds the images of an OTA update by these. */
    fileHashes: string[];
    width?: number;
    height?: number;
};
/** Adds each extension to the defaults, or removes it when it starts with `!`. */
export declare function createAssetExtensionSet(extra?: readonly string[]): ReadonlySet<string>;
export declare function isAssetPath(filePath: string, extensions?: ReadonlySet<string>): boolean;
/** Reads the format from the content, not the extension, so a JPEG named `.png` gets its size too (as in Metro). */
export declare function readImageDimensions(buffer: Buffer, ext: string): {
    width: number;
    height: number;
} | undefined;
export declare function discoverAsset(requestedPath: string, projectRoot: string, platform: NativePlatform): DiscoveredAsset | undefined;
export declare function assetModuleSource(asset: DiscoveredAsset): string;
export declare function androidResourceIdentifier(asset: DiscoveredAsset): string;
export declare function filterPlatformAssetScales(platform: NativePlatform, scales: readonly number[]): number[];
export declare function createAndroidKeepXml(assets: Iterable<DiscoveredAsset>): string;
export type WriteReleaseAssetsOptions = {
    /** iOS Xcode asset catalog directory (`--asset-catalog-dest`); writes `RNAssets.xcassets/*.imageset`. */
    assetCatalogDest?: string;
};
export declare function writeReleaseAssets(assets: Iterable<DiscoveredAsset>, destDir: string, platform: NativePlatform, options?: WriteReleaseAssetsOptions): string[];
export type ExpoUpdatesEmbeddedAsset = {
    name: string;
    type: string;
    scale: number;
    packagerHash: string;
    subdirectory: string;
    scales?: number[];
    resourcesFilename?: string;
    resourcesFolder?: "drawable" | "raw";
    nsBundleDir?: string;
    nsBundleFilename?: string;
};
export type ExpoUpdatesEmbeddedManifest = {
    id: string;
    commitTime: number;
    assets: ExpoUpdatesEmbeddedAsset[];
};
/**
 * Generates an `expo-updates`-compatible embedded `app.manifest` directly from discovered assets
 * (matches `expo-updates/utils/src/createManifestForBuildAsync.ts` without booting Metro).
 */
export declare function createExpoUpdatesEmbeddedManifest(assets: Iterable<DiscoveredAsset>, platform: NativePlatform): ExpoUpdatesEmbeddedManifest;
