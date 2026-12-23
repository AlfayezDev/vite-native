import type { NativePlatform } from "../core/adapter.js";
export type ExpoExportMetadata = {
    version: 0;
    bundler: "metro";
    fileMetadata: Partial<Record<NativePlatform, {
        bundle: string;
        assets: Array<{
            path: string;
            ext: string;
        }>;
    }>>;
};
export type ExportNativeOptions = {
    root: string;
    platforms?: readonly NativePlatform[];
    outputDir?: string;
    bytecode?: boolean;
    entryFile?: string;
    resetCache?: boolean;
    embeddedManifestDir?: string;
};
export type ExportNativeResult = {
    outputDir: string;
    metadataPath: string;
    assetMapPath: string;
    metadata: ExpoExportMetadata;
    embeddedManifestPaths: Partial<Record<NativePlatform, string>>;
};
export declare function exportNativeUpdate(options: ExportNativeOptions): Promise<ExportNativeResult>;
export declare function runExportCli(root: string, args: readonly string[]): Promise<number>;
