import { resolve } from "node:path";
import { buildNativeBundle } from "../core/hermes.ts";
import { assertNativePlatform } from "../types/protocol.ts";

function readFlagValue(args: readonly string[], name: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === undefined) continue;
    if (arg === name) return args[i + 1];
    if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
  }
  return undefined;
}

function readBoolFlag(args: readonly string[], name: string, defaultValue: boolean): boolean {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === undefined) continue;
    if (arg === name) {
      const next = args[i + 1];
      if (next === "true") return true;
      if (next === "false") return false;
      return true;
    }
    if (arg === `${name}=true`) return true;
    if (arg === `${name}=false`) return false;
    if (arg === `--no-${name.replace(/^--/, "")}`) return false;
  }
  return defaultValue;
}

export async function runBundleCli(root: string, args: readonly string[]): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`Usage: vite-native bundle [options]

  Drop-in React Native / Expo bundle command powered by Vite 8 / Rolldown + hermesc.

  --platform <android|ios>     Target platform (default: android)
  --dev <true|false>           Development mode (default: false)
  --entry-file <path>          Entry file (auto-detected when omitted or .virtual-metro-entry)
  --bundle-output <path>       Output path for JS or .hbc bundle
  --sourcemap-output <path>    Output path for source map
  --assets-dest <dir>          Output directory for Android drawables or iOS assets
  --asset-catalog-dest <dir>   Accepted for Xcode react-native-xcode.sh compatibility
  --minify <true|false>        Minify JS output (default: !dev)
  --bytecode                   Compile directly to Hermes .hbc bytecode with hermesc
  --keep-js                    Keep intermediate .js beside .hbc when --bytecode is used
  --max-workers <number>       Most threads that may run Babel at once (default: up to 4)
  --reset-cache                Ignore persistent disk transform caches
  --report                     Emit report.json with module sizes and timings`);
    return 0;
  }

  const platform = assertNativePlatform(readFlagValue(args, "--platform") ?? "android", "vite-native bundle");
  const dev = readBoolFlag(args, "--dev", false);
  const minify = readBoolFlag(args, "--minify", !dev);
  const bundleOutput = readFlagValue(args, "--bundle-output");
  const bytecode = readBoolFlag(args, "--bytecode", bundleOutput?.endsWith(".hbc") ?? false);
  const sourcemapOutput = readFlagValue(args, "--sourcemap-output");
  const assetsDest = readFlagValue(args, "--assets-dest");
  const assetCatalogDest = readFlagValue(args, "--asset-catalog-dest");
  const resetCache = args.includes("--reset-cache");
  const report = args.includes("--report");
  const keepJs = args.includes("--keep-js");

  const maxWorkers = readFlagValue(args, "--max-workers");
  if (maxWorkers !== undefined && !/^[1-9]\d*$/.test(maxWorkers)) {
    throw new Error(`vite-native bundle: --max-workers must be a positive whole number, got ${maxWorkers}`);
  }

  const rawEntry = readFlagValue(args, "--entry-file");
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
