import {
  readBoolFlag,
  readFlag
} from "./chunk-BR4XIDO2.js";
import {
  startNativeDevServer
} from "./chunk-IIHUMZPO.js";
import {
  buildNativeBundle
} from "./chunk-Q4KR4R3C.js";
import {
  readExpoConfig
} from "./chunk-6AYFTPJA.js";
import {
  assertNativePlatform
} from "./chunk-E73TPFPB.js";
import {
  hasInstalledPackage,
  resolveFromApp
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

// src/cli/launcher.ts
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
var run = promisify(execFile);
var OWN_FLAGS_WITH_VALUE = ["--host", "--entry-file"];
var startsOwnServer = (args) => !args.includes("--no-bundler") && !args.includes("--no-packager");
function launcherArgs(args, isExpo) {
  const passed = args.filter(
    (arg, i) => arg !== "--reset-cache" && !OWN_FLAGS_WITH_VALUE.some((flag) => arg === flag || args[i - 1] === flag || arg.startsWith(`${flag}=`))
  );
  if (!startsOwnServer(args)) return passed;
  if (!isExpo) return [...passed, "--no-packager"];
  const hasPort = passed.some((arg) => arg === "-p" || arg === "--port" || arg.startsWith("--port="));
  return hasPort ? passed : [...passed, "--no-bundler"];
}
async function detectLanIp() {
  const override = process.env.REACT_NATIVE_PACKAGER_HOSTNAME?.trim();
  if (override) return override;
  const { lanNetwork } = createRequire(import.meta.url)("lan-network");
  const { address, internal } = await lanNetwork();
  return internal ? void 0 : address;
}
function nativeCli(root, isExpo) {
  const [name, bin] = isExpo ? ["expo", "bin/cli"] : ["react-native", "cli.js"];
  const manifest = resolveFromApp(root, `${name}/package.json`);
  if (!manifest) throw new Error(`vite-native: ${name} is not installed`);
  return join(dirname(manifest), bin);
}
async function runNativeLauncher(root, platform, args) {
  const isExpo = hasInstalledPackage(root, "expo");
  const command = isExpo ? `run:${platform}` : `run-${platform}`;
  const env = { ...process.env };
  const port = readFlag(args, "--port") ?? readFlag(args, "-p");
  if (port && port !== "8081") {
    Object.assign(env, { VITE_NATIVE_PORT: port, VITE_NATIVE_LAN_IP: await detectLanIp() ?? "" });
  }
  const cliArgs = [nativeCli(root, isExpo), command, ...launcherArgs(args, isExpo)];
  return spawn(process.execPath, cliArgs, { cwd: root, stdio: "inherit", env });
}
function expoLink(root, host) {
  if (!hasInstalledPackage(root, "expo")) return void 0;
  if (!hasInstalledPackage(root, "expo-dev-client")) return `exp://${host}`;
  const slug = String(readExpoConfig(root)?.slug ?? "").replace(/[^A-Za-z0-9+\-.]/g, "");
  return `exp+${slug.toLowerCase()}://expo-development-client/?url=${encodeURIComponent(`http://${host}`)}`;
}
function findAdb() {
  const home = homedir();
  const sdks = [
    process.env.ANDROID_HOME,
    join(home, "Library/Android/sdk"),
    join(home, "Android/Sdk"),
    join(home, "AppData/Local/Android/Sdk")
  ];
  const adb = process.platform === "win32" ? "adb.exe" : "adb";
  return sdks.map((sdk) => join(sdk ?? "", "platform-tools", adb)).find(existsSync) ?? adb;
}
async function androidDevices(link, port) {
  const adb = findAdb();
  const { stdout } = await run(adb, ["devices"]);
  return [...stdout.matchAll(/^(\S+)\tdevice$/gm)].map(([, device = ""]) => async () => {
    await run(adb, ["-s", device, "reverse", `tcp:${port}`, `tcp:${port}`]);
    const start = await run(adb, ["-s", device, "shell", `am start -a android.intent.action.VIEW -d '${link}'`]);
    if (/Error/.test(start.stdout + start.stderr)) throw new Error(start.stderr);
  });
}
async function iosSimulators(root, link) {
  const simctl = (...args) => run("xcrun", ["simctl", ...args]);
  const { ios } = readExpoConfig(root) ?? {};
  const appId = link.startsWith("exp:") ? "host.exp.Exponent" : ios?.bundleIdentifier;
  const { stdout } = await simctl("list", "devices", "booted");
  return [...stdout.matchAll(/\(([\dA-F-]{36})\) \(Booted\)/g)].map(([, device = ""]) => async () => {
    if (appId) {
      await simctl("get_app_container", device, appId);
      const key = `com.apple.CoreSimulator.CoreSimulatorBridge-->${link.split(":")[0]}`;
      await simctl("spawn", device, "defaults", "write", "com.apple.launchservices.schemeapproval", key, appId);
    }
    await simctl("openurl", device, link);
  });
}
async function openApp(root, platform, port) {
  const link = expoLink(root, `localhost:${port}`);
  if (!link) {
    await runNativeLauncher(root, platform, ["--port", String(port)]);
    return;
  }
  const fail = (reason) => console.log(`  [vite-native] ${reason}. \`vite-native ${platform}\` builds the app and opens it`);
  try {
    const devices = await (platform === "android" ? androidDevices(link, port) : iosSimulators(root, link));
    if (devices.length === 0)
      return fail(`no ${platform === "android" ? "Android device" : "iOS simulator"} is running`);
    for (const open of devices) {
      const opened = await open().then(
        () => true,
        () => false
      );
      if (opened) return;
    }
    fail("the app is not installed yet");
  } catch {
    fail(`could not find ${platform === "android" ? "adb, which comes with the Android SDK" : "Xcode"}`);
  }
}

// src/cli/dev.ts
import { renderUnicodeCompact } from "uqr";
async function exitAfterFlush(status) {
  for (const stream of [process.stdout, process.stderr]) {
    await new Promise((done) => stream.write("", () => done()));
  }
  process.exit(status);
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
async function openDevTools(url) {
  const { status } = await fetch(`${url}/open-debugger`, { method: "POST" });
  if (status === 404) console.log("  [vite-native] no app is connected");
}
async function runDev(options) {
  const { root } = options;
  const srv = await startServer(options);
  const { port } = srv;
  const lanIp = isLocalHost(options.host) ? void 0 : await detectLanIp();
  const link = lanIp && expoLink(root, `${lanIp}:${port}`);
  const printIntro = () => {
    console.log("\n  vite-native\n");
    if (link && process.stdout.isTTY) {
      const lines = renderUnicodeCompact(link, { border: 2 }).split("\n");
      console.log(`${lines.map((line) => `  \x1B[97;40m${line}\x1B[0m`).join("\n")}
`);
    }
    console.log(`  Local:   http://localhost:${port}`);
    if (lanIp) console.log(`  Network: http://${lanIp}:${port}`);
    if (link) console.log(`  Expo:    ${link}`);
    console.log("\n  [a] Android · [i] iOS · [j] DevTools · [r] reload · [d] dev menu · [c] clear · [q] quit\n");
  };
  printIntro();
  const stop = async () => {
    await srv.close();
    process.exit(0);
  };
  process.once("SIGINT", () => void stop());
  process.once("SIGTERM", () => void stop());
  if (process.stdin.isTTY) {
    const shortcuts = {
      a: ["opening the app on Android...", () => openApp(root, "android", port)],
      i: ["opening the app on iOS...", () => openApp(root, "ios", port)],
      j: ["opening React Native DevTools...", () => openDevTools(`http://localhost:${port}`)],
      r: ["reloading connected devices...", srv.reloadAll],
      d: ["opening the dev menu...", srv.openDevMenu]
    };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (key) => {
      const [log, action] = shortcuts[key] ?? [];
      if (key === "" || key === "q") void stop();
      else if (key === "c") {
        console.clear();
        printIntro();
      } else if (action) {
        console.log(`  [vite-native] ${log}`);
        void action();
      }
    });
  }
  return await new Promise(() => {
  });
}

export {
  runBundleCli,
  startsOwnServer,
  runNativeLauncher,
  exitAfterFlush,
  isServing,
  startServer,
  runDev
};
