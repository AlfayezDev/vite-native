#!/usr/bin/env node
import {
  detectLanIp,
  exitAfterFlush,
  isServing,
  runBundleCli,
  runDev,
  startServer
} from "./chunks/chunk-53C5CM46.js";
import {
  PACKAGE_NAME,
  applyGradleViteBundler,
  applyXcodeViteEnv,
  escapeRegExp,
  runExportCli
} from "./chunks/chunk-JHPM6WC3.js";
import {
  readFlag
} from "./chunks/chunk-BR4XIDO2.js";
import "./chunks/chunk-D7HOVRFC.js";
import {
  buildNativeBundle,
  findHermesc
} from "./chunks/chunk-67JMXTAC.js";
import {
  readReactNativeVersion,
  resolveAppEntry,
  validatePort
} from "./chunks/chunk-WCANA5ZN.js";
import {
  assertNativePlatform
} from "./chunks/chunk-E73TPFPB.js";
import {
  createBabelPluginResolver,
  findBabelCore,
  hasInstalledPackage
} from "./chunks/chunk-CGFU5IVA.js";

// src/cli/index.ts
import { spawn } from "node:child_process";

// src/cli/doctor.ts
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

// src/cli/scripts.ts
var RUNNER = String.raw`(?:(?:npx|bunx|yarn|bun|pnpm|pnpm exec)\s+)?`;
var VARIABLES = String.raw`(?:cross-env\s+)?(?:\w+=\S*\s+)*`;
var EXPO_COMMAND = new RegExp(`^(${VARIABLES}${RUNNER})expo\\s+(start|run:android|run:ios)(?:\\s+(.*))?$`);
var NATIVE_BY_METRO = /(?:^|[\s/])expo\s+(?:start|run:\w+|export(?::embed)?)\b/;
var WEB = /\s(?:--web|-w)\b|(?:--platform|-p)[\s=]+web\b/;
var NATIVE = /\b(?:android|ios|all)\b/;
var DROPPED = /* @__PURE__ */ new Set(["--dev-client", "-d", "--go", "-g", "--lan"]);
var PLATFORM = { "--android": "android", "-a": "android", "--ios": "ios", "-i": "ios" };
function convertStart(flags) {
  const args2 = flags.split(/\s+/).filter(Boolean);
  const kept = [];
  let command2 = "dev";
  for (let i = 0; i < args2.length; i++) {
    const arg = args2[i];
    if (DROPPED.has(arg)) continue;
    if (PLATFORM[arg] && command2 === "dev") command2 = PLATFORM[arg];
    else if (arg === "--clear" || arg === "-c") kept.push("--reset-cache");
    else if (arg === "--localhost") kept.push("--host", "localhost");
    else if ((arg === "--port" || arg === "-p") && args2[i + 1]) kept.push("--port", args2[++i]);
    else return void 0;
  }
  return [command2, ...kept];
}
function convert(command2) {
  const [, prefix = "", name, flags = ""] = EXPO_COMMAND.exec(command2) ?? [];
  if (!name || /\bEXPO_(?!PUBLIC_)/.test(prefix)) return command2;
  const converted = name === "start" ? convertStart(flags) : [name.slice("run:".length), flags].filter(Boolean);
  return converted ? `${prefix}vite-native ${converted.join(" ")}` : command2;
}
function convertScripts(scripts) {
  return Object.fromEntries(
    Object.entries(scripts).map(([name, script]) => [
      name,
      script.split(/(\s*(?:&&|\|\||;)\s*)/).map(convert).join("")
    ])
  );
}
var usesMetro = (command2) => NATIVE_BY_METRO.test(command2) && (NATIVE.test(command2) || !WEB.test(command2));
function metroScripts(scripts) {
  return Object.entries(scripts).filter(([, script]) => script.split(/&&|\|\||;/).some(usesMetro)).map(([name]) => name);
}

// src/cli/doctor.ts
function runDoctor(projectRoot) {
  const absRoot = resolve(projectRoot);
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
    const { scripts = {} } = req("./package.json");
    const left = metroScripts(scripts);
    if (left.length > 0) {
      warn("package.json", `scripts that use Metro: ${left.join(", ")}. \`vite-native init\` changes those it can`);
    }
  } else {
    console.log("  [info] expo: not installed");
  }
  if (!findBabelCore(absRoot)) {
    warn("@babel/core", "not installed. React Native's own files need it, because they have Flow types");
  }
  if (!createBabelPluginResolver(absRoot)("react-refresh/babel")) {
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
import { join as join2, resolve as resolve2 } from "node:path";
var VITE_CONFIGS = ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"];
var APP_CONFIGS = ["app.config.ts", "app.config.js", "app.config.mjs", "app.config.cjs"];
var NEW_VITE_CONFIG = `import { defineConfig } from "vite";
import { viteNative } from "${PACKAGE_NAME}/vite";

export default defineConfig({
  plugins: [viteNative()],
});
`;
var METRO_CONFIG = {
  name: "metro.config",
  module: `${PACKAGE_NAME}/metro`,
  create: `const { getDefaultConfig } = require("expo/metro-config");
const { webOnly } = require("${PACKAGE_NAME}/metro");

// vite-native bundles Android and iOS.
module.exports = webOnly(getDefaultConfig(__dirname));
`,
  append: `
// vite-native bundles Android and iOS. Keep this last.
module.exports = require("${PACKAGE_NAME}/metro").webOnly(module.exports);
`,
  byHand: `Put \`webOnly()\` from "${PACKAGE_NAME}/metro" around the config`
};
var REACT_NATIVE_CONFIG = {
  name: "react-native.config",
  module: `${PACKAGE_NAME}/commands`,
  create: `const { commands } = require("${PACKAGE_NAME}/commands");

module.exports = { commands };
`,
  append: `
// \`start\` and \`bundle\` with vite-native.
module.exports.commands = [
  ...(module.exports.commands ?? []),
  ...require("${PACKAGE_NAME}/commands").commands,
];
`,
  byHand: `Add \`commands\` from "${PACKAGE_NAME}/commands" to \`commands\``
};
function parseJson(file, text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    console.error(`vite-native init: ${file} is not valid JSON. ${error.message}`);
    process.exit(1);
  }
}
function runInit(projectRoot, args2 = []) {
  const root2 = resolve2(projectRoot);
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
      const json = parseJson("app.json", text);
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
  const packageText = existsSync2(join2(root2, "package.json")) ? readFileSync2(join2(root2, "package.json"), "utf8") : "{}";
  const { type, scripts = {} } = parseJson(
    "package.json",
    packageText
  );
  const extendConfig = ({ name, module, create, append, byHand }) => {
    const existing = ["js", "cjs", "mjs", "ts"].map((ext) => `${name}.${ext}`).find((it) => existsSync2(join2(root2, it)));
    const file = existing ?? `${name}.${type === "module" ? "cjs" : "js"}`;
    patch(file, `${existing ? "Changed" : "Created"} ${file}`, (text) => {
      if (text.includes(module)) return text;
      if (!existing) return create;
      if (text.includes("module.exports")) return text + append;
      console.log(`  ! ${byHand} in ${file} yourself`);
      return text;
    });
  };
  if (hasInstalledPackage(root2, "expo")) {
    const converted = convertScripts(scripts);
    const changed = Object.keys(scripts).filter((name) => converted[name] !== scripts[name]);
    patch(
      "package.json",
      `Changed scripts in package.json: ${changed.join(", ")}`,
      (text) => changed.reduce((result, name) => {
        const [key, before] = [name, scripts[name]].map((it) => escapeRegExp(JSON.stringify(it)));
        const after = JSON.stringify(converted[name]);
        return result.replace(new RegExp(`(${key}\\s*:\\s*)${before}`), (_, start) => start + after);
      }, text)
    );
    const left = metroScripts(converted);
    if (left.length > 0) console.log(`  ! Scripts in package.json that still use Metro: ${left.join(", ")}`);
    extendConfig(METRO_CONFIG);
  } else {
    extendConfig(REACT_NATIVE_CONFIG);
  }
  if (existsSync2(join2(root2, ".gitignore"))) {
    patch(
      ".gitignore",
      "Added .vite-native to .gitignore",
      (text) => /^\/?\.vite-native\b/m.test(text) ? text : `${text.trimEnd()}

# vite-native
.vite-native/
`.trimStart()
    );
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
function devOptions(rawArgs) {
  const port = readFlag(rawArgs, "--port") ?? readFlag(rawArgs, "-p");
  return {
    root,
    port: port ? validatePort(Number(port), "--port") : void 0,
    host: readFlag(rawArgs, "--host"),
    entryFile: readFlag(rawArgs, "--entry-file"),
    resetCache: rawArgs.includes("--reset-cache")
  };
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
  init       Set up the app, and make its own commands use vite-native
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
  const options = devOptions(args);
  if (startsOwnServer(args) && await isServing(options)) {
    console.log("vite-native: the dev server of this app is already running. Its logs stay in the other window");
  } else if (startsOwnServer(args)) {
    const srv = await startServer(options);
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
  await runDev(devOptions(args));
} else {
  throw new Error(`Unknown command: ${command}. Run \`vite-native --help\` for the list.`);
}
