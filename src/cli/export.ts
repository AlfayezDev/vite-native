import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { NativePlatform } from "../core/adapter.ts";
import { createExpoUpdatesEmbeddedManifest, type DiscoveredAsset } from "../core/assets.ts";
import { buildNativeBundle } from "../core/hermes.ts";
import { assertNativePlatform } from "../types/protocol.ts";
import { readFlag } from "./flags.ts";

export type ExpoExportMetadata = {
  version: 0;
  bundler: "metro";
  fileMetadata: Partial<
    Record<
      NativePlatform,
      {
        bundle: string;
        assets: Array<{ path: string; ext: string }>;
      }
    >
  >;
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

export async function exportNativeUpdate(options: ExportNativeOptions): Promise<ExportNativeResult> {
  const root = resolve(options.root);
  const platforms = options.platforms ?? (["android", "ios"] as const);
  const outputDir = resolve(root, options.outputDir ?? "dist");
  const bytecode = options.bytecode ?? true;

  mkdirSync(outputDir, { recursive: true });
  const assetsOutDir = join(outputDir, "assets");
  mkdirSync(assetsOutDir, { recursive: true });

  const fileMetadata: ExpoExportMetadata["fileMetadata"] = {};
  const assetMap: Record<
    string,
    {
      name: string;
      type: string;
      httpServerLocation: string;
      scales: number[];
      hash: string;
      files: string[];
      fileHashes: string[];
      width?: number;
      height?: number;
    }
  > = {};
  const embeddedManifestPaths: Partial<Record<NativePlatform, string>> = {};

  for (const platform of platforms) {
    const stageDir = join(outputDir, ".vite-native-stage", platform);
    const ext = bytecode ? "hbc" : "js";
    const built = await buildNativeBundle({
      root,
      platform,
      dev: false,
      bytecode,
      minify: true,
      outDir: stageDir,
      entryFile: options.entryFile,
      resetCache: options.resetCache,
    });

    const bundleBytes = readFileSync(built.bundlePath);
    const bundleHash = createHash("md5").update(bundleBytes).digest("hex");
    const relBundlePath = `_expo/static/js/${platform}/index-${bundleHash}.${ext}`;
    const destBundlePath = join(outputDir, relBundlePath);
    mkdirSync(join(outputDir, `_expo/static/js/${platform}`), { recursive: true });
    writeFileSync(destBundlePath, bundleBytes);
    if (built.sourcemapPath) {
      copyFileSync(built.sourcemapPath, `${destBundlePath}.map`);
    }

    const seenPaths = new Set<string>();
    const platformAssets: Array<{ path: string; ext: string }> = [];
    for (const asset of built.discoveredAssets as readonly DiscoveredAsset[]) {
      for (const [i, src] of asset.files.entries()) {
        const hash = asset.fileHashes[i];
        if (!hash) continue;
        const relPath = `assets/${hash}`;
        if (!seenPaths.has(relPath)) {
          seenPaths.add(relPath);
          platformAssets.push({ path: relPath, ext: asset.type });
          copyFileSync(src, join(assetsOutDir, hash));
        }
      }
      assetMap[asset.hash] = {
        name: asset.name,
        type: asset.type,
        httpServerLocation: asset.httpServerLocation,
        scales: asset.scales,
        hash: asset.hash,
        files: asset.files,
        fileHashes: asset.fileHashes,
        ...(asset.width !== undefined ? { width: asset.width } : {}),
        ...(asset.height !== undefined ? { height: asset.height } : {}),
      };
    }

    fileMetadata[platform] = {
      bundle: relBundlePath,
      assets: platformAssets,
    };

    if (options.embeddedManifestDir) {
      const targetDir = resolve(root, options.embeddedManifestDir);
      mkdirSync(targetDir, { recursive: true });
      const manifestPath = join(targetDir, platforms.length > 1 ? `app.${platform}.manifest` : "app.manifest");
      const embedded = createExpoUpdatesEmbeddedManifest(built.discoveredAssets, platform);
      writeFileSync(manifestPath, JSON.stringify(embedded));
      embeddedManifestPaths[platform] = manifestPath;
    }

    rmSync(stageDir, { recursive: true, force: true });
  }
  rmSync(join(outputDir, ".vite-native-stage"), { recursive: true, force: true });

  const metadata: ExpoExportMetadata = {
    version: 0,
    bundler: "metro",
    fileMetadata,
  };
  const metadataPath = join(outputDir, "metadata.json");
  const assetMapPath = join(outputDir, "assetmap.json");
  writeFileSync(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`);
  writeFileSync(assetMapPath, `${JSON.stringify(assetMap, null, 2)}\n`);

  return { outputDir, metadataPath, assetMapPath, metadata, embeddedManifestPaths };
}

export async function runExportCli(root: string, args: readonly string[]): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`Usage: vite-native export [options]

  Writes an update for expo-updates. Publish it with "eas update --skip-bundler".

  --platform <android|ios|all>   Default: all
  --output-dir <dir>             Default: dist
  --entry-file <path>            Default: main in package.json, or index
  --no-bytecode                  Write JavaScript instead of Hermes bytecode
  --embedded-manifest <dir>      Also write the app.manifest that a native build contains
  --reset-cache                  Ignore what earlier builds cached`);
    return 0;
  }

  const rawPlat = readFlag(args, "--platform") ?? "all";
  const platforms =
    rawPlat === "all" ? (["android", "ios"] as const) : [assertNativePlatform(rawPlat, "vite-native export")];

  const result = await exportNativeUpdate({
    root,
    platforms,
    outputDir: readFlag(args, "--output-dir"),
    bytecode: !args.includes("--no-bytecode"),
    entryFile: readFlag(args, "--entry-file"),
    resetCache: args.includes("--reset-cache"),
    embeddedManifestDir: readFlag(args, "--embedded-manifest"),
  });

  const summary = platforms
    .map((p) => {
      const m = result.metadata.fileMetadata[p];
      return `${p}: ${m?.bundle ?? "?"} (${m?.assets.length ?? 0} assets)`;
    })
    .join(" · ");
  console.log(`vite-native export -> ${result.outputDir} (${summary})`);
  return 0;
}
