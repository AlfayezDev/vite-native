#!/usr/bin/env node
import {
  PACKAGE_NAME,
  applyGradleViteBundler,
  applyXcodeViteEnv,
  runExportCli
} from "./chunks/chunk-7TN6C6D6.js";
import {
  hasInstalledPackage,
  runDoctor,
  startNativeDevServer
} from "./chunks/chunk-7M6XJEM4.js";
import {
  buildNativeBundle,
  validatePort
} from "./chunks/chunk-DDKDSJTF.js";
import {
  assertNativePlatform
} from "./chunks/chunk-E73TPFPB.js";
import "./chunks/chunk-MOHXA56A.js";

// src/cli/index.ts
import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";

// src/cli/bundle.ts
import { resolve } from "node:path";
function readFlagValue(args2, name) {
  for (let i = 0; i < args2.length; i++) {
    const arg = args2[i];
    if (arg === void 0) continue;
    if (arg === name) return args2[i + 1];
    if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
  }
  return void 0;
}
function readBoolFlag(args2, name, defaultValue) {
  for (let i = 0; i < args2.length; i++) {
    const arg = args2[i];
    if (arg === void 0) continue;
    if (arg === name) {
      const next = args2[i + 1];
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
async function runBundleCli(root2, args2) {
  if (args2.includes("--help") || args2.includes("-h")) {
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
  const platform = assertNativePlatform(readFlagValue(args2, "--platform") ?? "android", "vite-native bundle");
  const dev = readBoolFlag(args2, "--dev", false);
  const minify = readBoolFlag(args2, "--minify", !dev);
  const bundleOutput = readFlagValue(args2, "--bundle-output");
  const bytecode = readBoolFlag(args2, "--bytecode", bundleOutput?.endsWith(".hbc") ?? false);
  const sourcemapOutput = readFlagValue(args2, "--sourcemap-output");
  const assetsDest = readFlagValue(args2, "--assets-dest");
  const assetCatalogDest = readFlagValue(args2, "--asset-catalog-dest");
  const resetCache = args2.includes("--reset-cache");
  const report = args2.includes("--report");
  const keepJs = args2.includes("--keep-js");
  const maxWorkers = readFlagValue(args2, "--max-workers");
  if (maxWorkers !== void 0 && !/^[1-9]\d*$/.test(maxWorkers)) {
    throw new Error(`vite-native bundle: --max-workers must be a positive whole number, got ${maxWorkers}`);
  }
  const rawEntry = readFlagValue(args2, "--entry-file");
  const entryFile = !rawEntry || rawEntry.includes(".virtual-metro-entry") ? void 0 : rawEntry;
  const result = await buildNativeBundle({
    root: resolve(root2),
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

// src/cli/init.ts
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve as resolve2 } from "node:path";
function runInit(projectRoot, args2 = []) {
  const absRoot = resolve2(projectRoot);
  const actions = [];
  const appJsonPath = join(absRoot, "app.json");
  if (existsSync(appJsonPath)) {
    try {
      const json = JSON.parse(readFileSync(appJsonPath, "utf8"));
      if (json.expo) {
        const plugins = Array.isArray(json.expo.plugins) ? json.expo.plugins : [];
        const hasPlugin = plugins.some((p) => p === PACKAGE_NAME || Array.isArray(p) && p[0] === PACKAGE_NAME);
        if (!hasPlugin) {
          json.expo.plugins = [...plugins, PACKAGE_NAME];
          writeFileSync(appJsonPath, `${JSON.stringify(json, null, 2)}
`);
          actions.push(`Added "${PACKAGE_NAME}" to app.json expo.plugins`);
        }
      }
    } catch {
    }
  }
  const gradlePath = join(absRoot, "android", "app", "build.gradle");
  if (existsSync(gradlePath)) {
    const before = readFileSync(gradlePath, "utf8");
    const after = applyGradleViteBundler(before, true);
    if (after !== before) {
      writeFileSync(gradlePath, after);
      actions.push("Patched android/app/build.gradle react { cliFile, bundleCommand }");
    }
  }
  const iosDir = join(absRoot, "ios");
  if (existsSync(iosDir)) {
    const envPath = join(iosDir, ".xcode.env.local");
    const before = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
    const after = applyXcodeViteEnv(before, true);
    if (after !== before) {
      writeFileSync(envPath, after);
      actions.push("Updated ios/.xcode.env.local (CLI_PATH, BUNDLE_COMMAND)");
    }
  }
  const hasViteConfig = ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"].some(
    (f) => existsSync(join(absRoot, f))
  );
  if (!hasViteConfig && args2.includes("--vite-config")) {
    writeFileSync(
      join(absRoot, "vite.config.ts"),
      `import { defineConfig } from "vite";
import { viteNative } from "${PACKAGE_NAME}/vite";

export default defineConfig({
  plugins: [viteNative()],
});
`
    );
    actions.push("Created vite.config.ts");
  }
  if (actions.length === 0) {
    console.log("vite-native init: project is already configured (nothing changed).");
  } else {
    for (const line of actions) console.log(`  + ${line}`);
  }
  return 0;
}

// src/cli/launcher-args.ts
var OWN_FLAGS_WITH_VALUE = ["--host", "--entry-file"];
var startsOwnServer = (args2) => !args2.includes("--no-bundler") && !args2.includes("--no-packager");
function launcherArgs(args2, isExpo) {
  const passed = args2.filter(
    (arg, i) => arg !== "--reset-cache" && !OWN_FLAGS_WITH_VALUE.some((flag) => arg === flag || args2[i - 1] === flag || arg.startsWith(`${flag}=`))
  );
  if (!startsOwnServer(args2)) return passed;
  if (!isExpo) return [...passed, "--no-packager"];
  const hasPort = passed.some((arg) => arg === "-p" || arg === "--port" || arg.startsWith("--port="));
  return hasPort ? passed : [...passed, "--no-bundler"];
}

// src/cli/index.ts
var [command = "dev", ...args] = process.argv.slice(2);
var root = process.cwd();
async function exitAfterFlush(status) {
  for (const stream of [process.stdout, process.stderr]) {
    await new Promise((done) => stream.write("", () => done()));
  }
  process.exit(status);
}
function flagValue(rawArgs, name) {
  const idx = rawArgs.indexOf(name);
  if (idx >= 0) return rawArgs[idx + 1];
  const eq = rawArgs.find((a) => a.startsWith(`${name}=`));
  return eq ? eq.slice(name.length + 1) : void 0;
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
async function startServer(rawArgs) {
  const rawPort = flagValue(rawArgs, "--port") ?? flagValue(rawArgs, "-p");
  try {
    return await startNativeDevServer({
      root,
      port: rawPort ? validatePort(Number(rawPort), "--port") : 8081,
      host: flagValue(rawArgs, "--host") ?? true,
      entryFile: flagValue(rawArgs, "--entry-file"),
      resetCache: rawArgs.includes("--reset-cache")
    });
  } catch (error) {
    if (error.code !== "EADDRINUSE") throw error;
    console.error(error.message);
    return await exitAfterFlush(1);
  }
}
function runNativeLauncher(projectRoot, platform, extraArgs) {
  const isExpo = hasInstalledPackage(projectRoot, "expo");
  const cliArgs = isExpo ? ["expo", `run:${platform}`] : ["react-native", `run-${platform}`];
  cliArgs.push(...launcherArgs(extraArgs, isExpo));
  const env = { ...process.env };
  const port = flagValue(extraArgs, "--port") ?? flagValue(extraArgs, "-p");
  if (port && port !== "8081") Object.assign(env, { VITE_NATIVE_PORT: port, VITE_NATIVE_LAN_IP: detectLanIp() ?? "" });
  return spawn("npx", cliArgs, { cwd: projectRoot, stdio: "inherit", env });
}
var wantsHelp = args.includes("--help") || args.includes("-h");
if (["help", "--help", "-h"].includes(command) || wantsHelp && command !== "bundle" && command !== "export") {
  console.log(`Usage: vite-native <command> [options]

  dev        Start the Vite 8 native dev server (:8081) for iOS, Android, Expo Dev Client & Expo Go
  bundle     Drop-in React Native Gradle / Xcode bundle hook powered by Vite 8 / Rolldown
  build      Build a standalone Hermes bytecode bundle (--platform android|ios [--report] [--keep-js])
  export     Export Expo Updates / OTA-compatible bundles (metadata.json, .hbc, hashed assets)
  android    Start Vite dev server and launch Android (expo run:android / react-native run-android)
  ios        Start Vite dev server and launch iOS (expo run:ios / react-native run-ios)
  init       Wire Vite native bundling into app.json, android/app/build.gradle, and ios/.xcode.env.local
  doctor     Verify Vite 8, React Native, hermesc, entry resolution, and Metro migration hints`);
  await exitAfterFlush(0);
}
if (command === "bundle") {
  await exitAfterFlush(await runBundleCli(root, args));
}
if (command === "export") {
  await exitAfterFlush(await runExportCli(root, args));
}
if (command === "init") {
  await exitAfterFlush(runInit(root, args));
}
if (command === "doctor") {
  await exitAfterFlush(runDoctor(root));
}
if (command === "build") {
  const platform = assertNativePlatform(flagValue(args, "--platform") ?? "android", "vite-native build");
  const result = await buildNativeBundle({
    root,
    platform,
    dev: args.includes("--dev"),
    bytecode: !args.includes("--no-bytecode"),
    entryFile: flagValue(args, "--entry-file"),
    outDir: flagValue(args, "--out-dir"),
    report: args.includes("--report"),
    keepJs: args.includes("--keep-js"),
    resetCache: args.includes("--reset-cache")
  });
  const sizeMB = ((args.includes("--no-bytecode") ? result.jsBytes : result.hbcBytes) / 1048576).toFixed(2);
  console.log(
    `vite-native build (${platform} · ${sizeMB} MB · ${result.moduleCount} modules · ${result.assetCount} assets · ${Math.round(result.totalMs)}ms) -> ${result.bundlePath}`
  );
  await exitAfterFlush(0);
}
if (command === "android" || command === "ios") {
  let viteServer;
  if (startsOwnServer(args)) {
    const srv = await startServer(args);
    viteServer = srv;
    console.log(`vite-native: Vite 8 native dev server listening on ${srv.url}`);
  }
  const child = runNativeLauncher(root, command, args);
  const stop = () => {
    child.kill("SIGINT");
    void viteServer?.close();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", () => {
    child.kill("SIGTERM");
    void viteServer?.close();
  });
  child.once("error", (error) => {
    console.error(error);
    void viteServer?.close();
    process.exitCode = 1;
  });
  child.once("exit", (code) => {
    process.exitCode = code ?? 1;
    if (code !== 0) void viteServer?.close();
  });
} else if (command === "dev" || command === "start") {
  const srv = await startServer(args);
  const lanIp = isLocalHost(flagValue(args, "--host")) ? void 0 : detectLanIp();
  const isExpo = hasInstalledPackage(root, "expo");
  console.log(`
  vite-native (Vite 8 · Rolldown + Hermes)
`);
  console.log(`  Local:   http://localhost:${srv.port}`);
  if (lanIp) {
    console.log(`  Network: http://${lanIp}:${srv.port}`);
    if (isExpo) console.log(`  Expo:    exp://${lanIp}:${srv.port}`);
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
        console.log("  [vite-native] opening DevMenu...");
        srv.openDevMenu();
      } else if (key === "c") console.clear();
    });
  }
  await new Promise(() => {
  });
} else {
  throw new Error(`Unknown command: ${command}. Run \`vite-native --help\` for available commands.`);
}
