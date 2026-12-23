#!/usr/bin/env node
import {
  applyGradleViteBundler,
  applyXcodeViteEnv,
  runExportCli
} from "./chunks/chunk-JF7W2X6Q.js";
import {
  startNativeDevServer
} from "./chunks/chunk-6TOSMRDS.js";
import {
  buildNativeBundle,
  findHermesc
} from "./chunks/chunk-NZ3IIYEH.js";
import {
  resolveAppEntry,
  validatePort
} from "./chunks/chunk-JDGLEUWT.js";
import {
  assertNativePlatform
} from "./chunks/chunk-E73TPFPB.js";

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
    entryFile
  });
  const sizeMB = ((bytecode ? result.hbcBytes : result.jsBytes) / 1048576).toFixed(2);
  console.log(
    `vite-native bundle (${platform} · ${bytecode ? "hbc" : "js"} · ${sizeMB} MB · ${result.moduleCount} modules · ${result.assetCount} assets · ${Math.round(result.totalMs)}ms) -> ${result.bundlePath}`
  );
  return 0;
}

// src/cli/doctor.ts
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve as resolve2 } from "node:path";
function hasInstalledPackage(projectRoot, pkgName) {
  try {
    createRequire(join(resolve2(projectRoot), "package.json")).resolve(`${pkgName}/package.json`);
    return true;
  } catch {
    return false;
  }
}
function runDoctor(projectRoot) {
  const absRoot = resolve2(projectRoot);
  const req = createRequire(join(absRoot, "package.json"));
  let failures = 0;
  const check = (label, fn) => {
    try {
      console.log(`  [ok]   ${label}: ${fn()}`);
    } catch (error) {
      failures++;
      console.log(`  [fail] ${label}: ${error.message}`);
    }
  };
  const warn = (label, msg) => console.log(`  [warn] ${label}: ${msg}`);
  console.log(`vite-native doctor (${absRoot})
`);
  check("vite", () => {
    const pkg = req("vite/package.json");
    const major = Number(pkg.version.split(".")[0]);
    if (major < 8) throw new Error(`found Vite ${pkg.version}, Vite 8+ is required`);
    return `v${pkg.version}`;
  });
  check("react-native", () => {
    const pkg = req("react-native/package.json");
    return `v${pkg.version}`;
  });
  check("hermesc", () => findHermesc(absRoot));
  check("entry (android)", () => {
    const e = resolveAppEntry(absRoot, "android");
    return e.kind === "expo-app-entry" ? `expo/AppEntry -> ${e.appComponentPath}` : e.path;
  });
  if (hasInstalledPackage(absRoot, "expo")) {
    console.log("  [ok]   expo: installed");
  } else {
    console.log("  [info] expo: not installed (bare React Native mode)");
  }
  if (!hasInstalledPackage(absRoot, "@babel/core")) {
    warn(
      "@babel/core",
      "not installed — Flow stripping, RN codegen, Worklets, and Hermes loop transforms require `@babel/core`"
    );
  }
  if (!hasInstalledPackage(absRoot, "react-refresh")) {
    warn("react-refresh", "not installed — React Fast Refresh requires `react-refresh` (bundled with Expo)");
  }
  for (const name of ["metro.config.js", "metro.config.cjs", "metro.config.ts"]) {
    const metroPath = join(absRoot, name);
    if (!existsSync(metroPath)) continue;
    const text = readFileSync(metroPath, "utf8");
    if (text.includes("react-native-svg-transformer")) {
      warn(
        name,
        "uses `react-native-svg-transformer` -> add an SVG Vite plugin (e.g. `vite-plugin-svgr`) in `vite.config.ts`"
      );
    }
    if (text.includes("withNativeWind")) {
      warn(name, "uses `withNativeWind` -> wire your Tailwind/CSS plugin in `vite.config.ts`");
    }
    if (text.includes("assetExts")) {
      warn(
        name,
        "customizes `resolver.assetExts` -> pass custom extensions via `viteNative({ assetExtensions: [...] })`"
      );
    }
  }
  const gradlePath = join(absRoot, "android", "app", "build.gradle");
  if (existsSync(gradlePath)) {
    const text = readFileSync(gradlePath, "utf8");
    if (text.includes("vite-native")) console.log("  [ok]   android/app/build.gradle: wired to vite-native");
    else
      warn(
        "android/app/build.gradle",
        "not wired yet — run `vite-native init` or `npx expo prebuild` with the Expo plugin"
      );
  }
  const xcodeEnvPath = join(absRoot, "ios", ".xcode.env.local");
  if (existsSync(join(absRoot, "ios"))) {
    const text = existsSync(xcodeEnvPath) ? readFileSync(xcodeEnvPath, "utf8") : "";
    if (text.includes("vite-native")) console.log("  [ok]   ios/.xcode.env.local: wired to vite-native");
    else
      warn(
        "ios/.xcode.env.local",
        "not wired yet — run `vite-native init` or `npx expo prebuild` with the Expo plugin"
      );
  }
  return failures > 0 ? 1 : 0;
}

// src/cli/init.ts
import { existsSync as existsSync2, readFileSync as readFileSync2, writeFileSync } from "node:fs";
import { join as join2, resolve as resolve3 } from "node:path";
function runInit(projectRoot, args2 = []) {
  const absRoot = resolve3(projectRoot);
  const actions = [];
  const appJsonPath = join2(absRoot, "app.json");
  if (existsSync2(appJsonPath)) {
    try {
      const json = JSON.parse(readFileSync2(appJsonPath, "utf8"));
      if (json.expo) {
        const plugins = Array.isArray(json.expo.plugins) ? json.expo.plugins : [];
        const hasPlugin = plugins.some((p) => p === "vite-native" || Array.isArray(p) && p[0] === "vite-native");
        if (!hasPlugin) {
          json.expo.plugins = [...plugins, "vite-native"];
          writeFileSync(appJsonPath, `${JSON.stringify(json, null, 2)}
`);
          actions.push(`Added "vite-native" to app.json expo.plugins`);
        }
      }
    } catch {
    }
  }
  const gradlePath = join2(absRoot, "android", "app", "build.gradle");
  if (existsSync2(gradlePath)) {
    const before = readFileSync2(gradlePath, "utf8");
    const after = applyGradleViteBundler(before, true);
    if (after !== before) {
      writeFileSync(gradlePath, after);
      actions.push("Patched android/app/build.gradle react { cliFile, bundleCommand }");
    }
  }
  const iosDir = join2(absRoot, "ios");
  if (existsSync2(iosDir)) {
    const envPath = join2(iosDir, ".xcode.env.local");
    const before = existsSync2(envPath) ? readFileSync2(envPath, "utf8") : "";
    const after = applyXcodeViteEnv(before, true);
    if (after !== before) {
      writeFileSync(envPath, after);
      actions.push("Updated ios/.xcode.env.local (CLI_PATH, BUNDLE_COMMAND)");
    }
  }
  const hasViteConfig = ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"].some(
    (f) => existsSync2(join2(absRoot, f))
  );
  if (!hasViteConfig && args2.includes("--vite-config")) {
    writeFileSync(
      join2(absRoot, "vite.config.ts"),
      `import { defineConfig } from "vite";
import { viteNative } from "vite-native/vite";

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
async function startServer(rawArgs) {
  const rawPort = flagValue(rawArgs, "--port") ?? flagValue(rawArgs, "-p");
  try {
    return await startNativeDevServer({
      root,
      port: rawPort ? validatePort(Number(rawPort), "--port") : 8081,
      host: true,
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
  const cliArgs = isExpo ? ["expo", `run:${platform}`, ...extraArgs] : ["react-native", `run-${platform}`, ...extraArgs];
  return spawn("npx", cliArgs, { cwd: projectRoot, stdio: "inherit" });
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
  const passthrough = [...args];
  const noBundlerFlag = hasInstalledPackage(root, "expo") ? "--no-bundler" : "--no-packager";
  let viteServer;
  if (!passthrough.includes("--no-bundler") && !passthrough.includes("--no-packager")) {
    const srv = await startServer(args);
    viteServer = srv;
    console.log(`vite-native: Vite 8 native dev server listening on ${srv.url}`);
    passthrough.push(noBundlerFlag);
  }
  const child = runNativeLauncher(root, command, passthrough);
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
  const lanIp = detectLanIp();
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
