import { resolve } from "node:path";
import { buildNativeBundle } from "../core/hermes.ts";
import { assertNativePlatform } from "../types/protocol.ts";
import { readBoolFlag, readFlag } from "./flags.ts";

export async function runBundleCli(root: string, args: readonly string[]): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`Usage: vite-native bundle [options]

  Takes the flags of React Native's own bundle command, so Gradle and Xcode can run it.

  --platform <android|ios>     Default: android
  --dev <true|false>           Default: false
  --entry-file <path>          Default: main in package.json, or index
  --bundle-output <path>       Where to write the bundle
  --sourcemap-output <path>    Where to write the source map
  --assets-dest <dir>          Where to write images and fonts
  --asset-catalog-dest <dir>   Where to write images for an iOS asset catalog
  --minify <true|false>        Default: true, or false with --dev
  --bytecode                   Compile to Hermes bytecode. Default when --bundle-output ends with .hbc
  --keep-js                    Keep the JavaScript next to the bytecode
  --max-workers <number>       Most threads that may run Babel at once (default: up to 4)
  --reset-cache                Ignore what earlier builds cached
  --report                     Write report.json with the size of each module`);
    return 0;
  }

  const platform = assertNativePlatform(readFlag(args, "--platform") ?? "android", "vite-native bundle");
  const dev = readBoolFlag(args, "--dev", false);
  const minify = readBoolFlag(args, "--minify", !dev);
  const bundleOutput = readFlag(args, "--bundle-output");
  const bytecode = readBoolFlag(args, "--bytecode", bundleOutput?.endsWith(".hbc") ?? false);
  const sourcemapOutput = readFlag(args, "--sourcemap-output");
  const assetsDest = readFlag(args, "--assets-dest");
  const assetCatalogDest = readFlag(args, "--asset-catalog-dest");
  const resetCache = args.includes("--reset-cache");
  const report = args.includes("--report");
  const keepJs = args.includes("--keep-js");

  const maxWorkers = readFlag(args, "--max-workers");
  if (maxWorkers !== undefined && !/^[1-9]\d*$/.test(maxWorkers)) {
    throw new Error(`vite-native bundle: --max-workers must be a positive whole number, got ${maxWorkers}`);
  }

  const rawEntry = readFlag(args, "--entry-file");
  const entryFile = !rawEntry || rawEntry.includes(".virtual-metro-entry") ? undefined : rawEntry;

  const result = await buildNativeBundle({
    root: resolve(root),
    platform,
    dev,
    minify,
    bytecode,
    bundleOutput,
    sourcemapOutput,
    assetsDest,
    assetCatalogDest,
    resetCache,
    report,
    keepJs,
    entryFile,
    maxWorkers: maxWorkers === undefined ? undefined : Number(maxWorkers),
  });

  const sizeMB = ((bytecode ? result.hbcBytes : result.jsBytes) / 1_048_576).toFixed(2);
  console.log(
    `vite-native bundle (${platform} · ${bytecode ? "hbc" : "js"} · ${sizeMB} MB · ${result.moduleCount} modules · ${result.assetCount} assets · ${Math.round(result.totalMs)}ms) -> ${result.bundlePath}`,
  );
  return 0;
}
