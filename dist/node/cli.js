#!/usr/bin/env node
import {
  PACKAGE_NAME,
  applyGradleViteBundler,
  applyXcodeViteEnv,
  readBoolFlag,
  readFlag,
  runExportCli
} from "./chunks/chunk-4JAQ5Q7E.js";
import {
  startNativeDevServer
} from "./chunks/chunk-WJ3LPNZF.js";
import {
  buildNativeBundle,
  findHermesc
} from "./chunks/chunk-G4SLGEVW.js";
import {
  readReactNativeVersion,
  resolveAppEntry,
  validatePort
} from "./chunks/chunk-4M3FS5S4.js";
import {
  assertNativePlatform
} from "./chunks/chunk-E73TPFPB.js";
import {
  hasInstalledPackage
} from "./chunks/chunk-PVV2QCUA.js";

// src/cli/index.ts
import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";

// src/cli/bundle.ts
import { resolve } from "node:path";
async function runBundleCli(root2, args2) {
  if (args2.includes("--help") || args2.includes("-h")) {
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
  const platform = assertNativePlatform(readFlag(args2, "--platform") ?? "android", "vite-native bundle");
  const dev = readBoolFlag(args2, "--dev", false);
  const minify = readBoolFlag(args2, "--minify", !dev);
  const bundleOutput = readFlag(args2, "--bundle-output");
  const bytecode = readBoolFlag(args2, "--bytecode", bundleOutput?.endsWith(".hbc") ?? false);
  const sourcemapOutput = readFlag(args2, "--sourcemap-output");
  const assetsDest = readFlag(args2, "--assets-dest");
  const assetCatalogDest = readFlag(args2, "--asset-catalog-dest");
  const resetCache = args2.includes("--reset-cache");
  const report = args2.includes("--report");
  const keepJs = args2.includes("--keep-js");
  const maxWorkers = readFlag(args2, "--max-workers");
  if (maxWorkers !== void 0 && !/^[1-9]\d*$/.test(maxWorkers)) {
    throw new Error(`vite-native bundle: --max-workers must be a positive whole number, got ${maxWorkers}`);
  }
  const rawEntry = readFlag(args2, "--entry-file");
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

// src/cli/doctor.ts
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve as resolve2 } from "node:path";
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
    const version = readReactNativeVersion(absRoot);
    if (!version) throw new Error("not installed");
    return `v${version}`;
  });
  check("hermesc", () => findHermesc(absRoot));
  check("entry (android)", () => {
    const e = resolveAppEntry(absRoot, "android");
    return e.kind === "expo-app-entry" ? `expo/AppEntry -> ${e.appComponentPath}` : e.path;
  });
  if (hasInstalledPackage(absRoot, "expo")) {
    console.log("  [ok]   expo: installed");
  } else {
    console.log("  [info] expo: not installed");
  }
  if (!hasInstalledPackage(absRoot, "@babel/core")) {
    warn("@babel/core", "not installed. React Native's own files need it, because they have Flow types");
  }
  if (!hasInstalledPackage(absRoot, "react-refresh")) {
    warn("react-refresh", "not installed. Fast Refresh needs it. Expo brings it along");
  }
  for (const name of ["metro.config.js", "metro.config.cjs", "metro.config.ts"]) {
    const metroPath = join(absRoot, name);
    if (!existsSync(metroPath)) continue;
    const text = readFileSync(metroPath, "utf8");
    if (text.includes("react-native-svg-transformer")) {
      warn(
        name,
        "uses `react-native-svg-transformer`. Add an SVG plugin such as `vite-plugin-svgr` to `vite.config.ts` instead"
      );
    }
    if (text.includes("withNativeWind")) {
      warn(name, "uses `withNativeWind`. NativeWind needs Metro, so it is not supported yet");
    }
    if (text.includes("assetExts")) {
      warn(name, "sets `resolver.assetExts`. Set `viteNative({ assetExtensions: [...] })` instead");
    }
    if (/unstable_conditionNames|resolverMainFields/.test(text)) {
      warn(
        name,
        "chooses which files of packages are used. Set the same in `viteNative({ resolve: { conditions, mainFields } })`"
      );
    }
  }
  const gradlePath = join(absRoot, "android", "app", "build.gradle");
  if (existsSync(gradlePath)) {
    const text = readFileSync(gradlePath, "utf8");
    if (text.includes("vite-native")) console.log("  [ok]   android/app/build.gradle: uses vite-native");
    else
      warn(
        "android/app/build.gradle",
        "still uses Metro. Run `vite-native init`, or `npx expo prebuild` with the Expo plugin"
      );
  }
  const xcodeEnvPath = join(absRoot, "ios", ".xcode.env.local");
  if (existsSync(join(absRoot, "ios"))) {
    const text = existsSync(xcodeEnvPath) ? readFileSync(xcodeEnvPath, "utf8") : "";
    if (text.includes("vite-native")) console.log("  [ok]   ios/.xcode.env.local: uses vite-native");
    else
      warn(
        "ios/.xcode.env.local",
        "still uses Metro. Run `vite-native init`, or `npx expo prebuild` with the Expo plugin"
      );
  }
  return failures > 0 ? 1 : 0;
}

// src/cli/init.ts
import { existsSync as existsSync2, readFileSync as readFileSync2, writeFileSync } from "node:fs";
import { join as join2, resolve as resolve3 } from "node:path";
var VITE_CONFIGS = ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"];
var APP_CONFIGS = ["app.config.ts", "app.config.js", "app.config.mjs", "app.config.cjs"];
var NEW_VITE_CONFIG = `import { defineConfig } from "vite";
import { viteNative } from "${PACKAGE_NAME}/vite";

export default defineConfig({
  plugins: [viteNative()],
});
`;
function parseAppJson(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    console.error(`vite-native init: app.json is not valid JSON. ${error.message}`);
    process.exit(1);
  }
}
function runInit(projectRoot, args2 = []) {
  const root2 = resolve3(projectRoot);
  const actions = [];
  const patch = (file, action, edit) => {
    const path = join2(root2, file);
    const before = existsSync2(path) ? readFileSync2(path, "utf8") : "";
    const after = edit(before);
    if (after === before) return;
    writeFileSync(path, after);
    actions.push(action);
  };
  const appConfig = APP_CONFIGS.find((file) => existsSync2(join2(root2, file)));
  if (appConfig) {
    const configs = [appConfig, "app.json"].filter((file) => existsSync2(join2(root2, file)));
    if (!configs.some((file) => readFileSync2(join2(root2, file), "utf8").includes(PACKAGE_NAME))) {
      console.log(`  ! Add "${PACKAGE_NAME}" to \`plugins\` in ${appConfig} yourself`);
    }
  } else if (existsSync2(join2(root2, "app.json"))) {
    patch("app.json", `Added "${PACKAGE_NAME}" to the plugins in app.json`, (text) => {
      const json = parseAppJson(text);
      const plugins = json.expo?.plugins ?? [];
      if (!json.expo || plugins.some((plugin) => [plugin].flat()[0] === PACKAGE_NAME)) return text;
      json.expo.plugins = [...plugins, PACKAGE_NAME];
      return `${JSON.stringify(json, null, 2)}
`;
    });
  }
  if (existsSync2(join2(root2, "android/app/build.gradle"))) {
    patch(
      "android/app/build.gradle",
      "Set cliFile and bundleCommand in android/app/build.gradle",
      (text) => applyGradleViteBundler(text, true)
    );
  }
  if (existsSync2(join2(root2, "ios"))) {
    patch(
      "ios/.xcode.env.local",
      "Set CLI_PATH and BUNDLE_COMMAND in ios/.xcode.env.local",
      (text) => applyXcodeViteEnv(text, true)
    );
  }
  if (args2.includes("--vite-config") && !VITE_CONFIGS.some((file) => existsSync2(join2(root2, file)))) {
    patch("vite.config.ts", "Created vite.config.ts", () => NEW_VITE_CONFIG);
  }
  for (const action of actions) console.log(`  + ${action}`);
  if (actions.length === 0) console.log("vite-native init: nothing to change");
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
  const rawPort = readFlag(rawArgs, "--port") ?? readFlag(rawArgs, "-p");
  try {
    return await startNativeDevServer({
      root,
      port: rawPort ? validatePort(Number(rawPort), "--port") : 8081,
      host: readFlag(rawArgs, "--host") ?? true,
      entryFile: readFlag(rawArgs, "--entry-file"),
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
  const port = readFlag(extraArgs, "--port") ?? readFlag(extraArgs, "-p");
  if (port && port !== "8081") Object.assign(env, { VITE_NATIVE_PORT: port, VITE_NATIVE_LAN_IP: detectLanIp() ?? "" });
  return spawn("npx", cliArgs, { cwd: projectRoot, stdio: "inherit", env });
}
var wantsHelp = args.includes("--help") || args.includes("-h");
if (["help", "--help", "-h"].includes(command) || wantsHelp && command !== "bundle" && command !== "export") {
  console.log(`Usage: vite-native <command> [options]

  dev        Start the dev server on port 8081, for Android, iOS, Expo Go and development builds
  android    Start the dev server, then build and open the Android app
  ios        Start the dev server, then build and open the iOS app
  bundle     Bundle the app. Gradle and Xcode run this for release builds
  build      Bundle the app to Hermes bytecode, without Gradle or Xcode
  export     Export an update for expo-updates
  init       Set up app.json, build.gradle and .xcode.env.local
  doctor     Check the versions and the setup of the app`);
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
  const platform = assertNativePlatform(readFlag(args, "--platform") ?? "android", "vite-native build");
  const result = await buildNativeBundle({
    root,
    platform,
    dev: args.includes("--dev"),
    bytecode: !args.includes("--no-bytecode"),
    entryFile: readFlag(args, "--entry-file"),
    outDir: readFlag(args, "--out-dir"),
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
    console.log(`vite-native: dev server listening on ${srv.url}`);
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
  const lanIp = isLocalHost(readFlag(args, "--host")) ? void 0 : detectLanIp();
  const isExpo = hasInstalledPackage(root, "expo");
  console.log("\n  vite-native\n");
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
        console.log("  [vite-native] opening the dev menu...");
        srv.openDevMenu();
      } else if (key === "c") console.clear();
    });
  }
  await new Promise(() => {
  });
} else {
  throw new Error(`Unknown command: ${command}. Run \`vite-native --help\` for the list.`);
}
