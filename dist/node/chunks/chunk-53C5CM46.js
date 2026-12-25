import {
  readBoolFlag,
  readFlag
} from "./chunk-BR4XIDO2.js";
import {
  startNativeDevServer
} from "./chunk-D7HOVRFC.js";
import {
  buildNativeBundle
} from "./chunk-67JMXTAC.js";
import {
  assertNativePlatform
} from "./chunk-E73TPFPB.js";
import {
  hasInstalledPackage
} from "./chunk-CGFU5IVA.js";

// src/cli/bundle.ts
import { resolve } from "node:path";
async function runBundleCli(root, args) {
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
  if (maxWorkers !== void 0 && !/^[1-9]\d*$/.test(maxWorkers)) {
    throw new Error(`vite-native bundle: --max-workers must be a positive whole number, got ${maxWorkers}`);
  }
  const rawEntry = readFlag(args, "--entry-file");
  const entryFile = !rawEntry || rawEntry.includes(".virtual-metro-entry") ? void 0 : rawEntry;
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
    maxWorkers: maxWorkers === void 0 ? void 0 : Number(maxWorkers)
  });
  const sizeMB = ((bytecode ? result.hbcBytes : result.jsBytes) / 1048576).toFixed(2);
  console.log(
    `vite-native bundle (${platform} · ${bytecode ? "hbc" : "js"} · ${sizeMB} MB · ${result.moduleCount} modules · ${result.assetCount} assets · ${Math.round(result.totalMs)}ms) -> ${result.bundlePath}`
  );
  return 0;
}

// src/cli/dev.ts
import { networkInterfaces } from "node:os";
async function exitAfterFlush(status) {
  for (const stream of [process.stdout, process.stderr]) {
    await new Promise((done) => stream.write("", () => done()));
  }
  process.exit(status);
}
function detectLanIp() {
  const nets = networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const addr of list ?? []) {
      if (addr.family === "IPv4" && !addr.internal) return addr.address;
    }
  }
  return void 0;
}
var isLocalHost = (host) => host === "localhost" || host === "127.0.0.1" || host === "::1";
async function isServing({ root, port = 8081 }) {
  try {
    const { headers } = await fetch(`http://localhost:${port}/status`, { signal: AbortSignal.timeout(2e3) });
    return headers.get("server") === "vite-native" && headers.get("x-react-native-project-root") === encodeURI(root);
  } catch {
    return false;
  }
}
async function startServer({ port = 8081, host, ...options }) {
  try {
    return await startNativeDevServer({ ...options, port, host: host ?? true });
  } catch (error) {
    if (error.code !== "EADDRINUSE") throw error;
    console.error(error.message);
    return await exitAfterFlush(1);
  }
}
async function runDev(options) {
  const srv = await startServer(options);
  const lanIp = isLocalHost(options.host) ? void 0 : detectLanIp();
  console.log("\n  vite-native\n");
  console.log(`  Local:   http://localhost:${srv.port}`);
  if (lanIp) {
    console.log(`  Network: http://${lanIp}:${srv.port}`);
    if (hasInstalledPackage(options.root, "expo")) console.log(`  Expo:    exp://${lanIp}:${srv.port}`);
  }
  console.log(`
  Shortcuts: [r] reload · [d] dev menu · [c] clear · [q] quit
`);
  const stop = async () => {
    await srv.close();
    process.exit(0);
  };
  process.once("SIGINT", () => {
    void stop();
  });
  process.once("SIGTERM", () => {
    void stop();
  });
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (key) => {
      if (key === "" || key === "q") void stop();
      else if (key === "r") {
        console.log("  [vite-native] reloading connected devices...");
        srv.reloadAll();
      } else if (key === "d") {
        console.log("  [vite-native] opening the dev menu...");
        srv.openDevMenu();
      } else if (key === "c") console.clear();
    });
  }
  return await new Promise(() => {
  });
}

export {
  runBundleCli,
  exitAfterFlush,
  detectLanIp,
  isServing,
  startServer,
  runDev
};
