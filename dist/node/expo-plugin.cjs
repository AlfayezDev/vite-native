"use strict";
var __importMetaUrl = require("node:url").pathToFileURL(__filename).href;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/plugins/expo.ts
var expo_exports = {};
__export(expo_exports, {
  PACKAGE_NAME: () => PACKAGE_NAME,
  applyGradleViteBundler: () => applyGradleViteBundler,
  applyXcodeViteEnv: () => applyXcodeViteEnv,
  default: () => expo_default,
  escapeRegExp: () => escapeRegExp,
  withViteNative: () => withViteNative
});
module.exports = __toCommonJS(expo_exports);
var import_promises = require("node:fs/promises");
var import_node_module = require("node:module");
var import_node_path = require("node:path");
var PACKAGE_NAME = "@alfayez-dev/vite-native";
var GRADLE_BEGIN = "    // vite-native: Vite 8 / Rolldown bundler (generated, do not edit)";
var GRADLE_END = "    // vite-native: end of Vite 8 / Rolldown bundler";
var GRADLE_BUNDLE_MARKER = "// vite-native: disable stale Metro task caching on BundleHermesCTask.";
var XCODE_BEGIN = "# vite-native: Vite 8 / Rolldown bundler (generated, do not edit)";
var XCODE_END = "# vite-native: end of Vite 8 / Rolldown bundler";
var escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var blockPattern = (begin, end) => new RegExp(`\\n?${escapeRegExp(begin)}[\\s\\S]*?${escapeRegExp(end)}`);
function findMatchingBrace(text, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i] ?? "";
    if (ch === "/" && text[i + 1] === "/") {
      const nl = text.indexOf("\n", i);
      if (nl < 0) return -1;
      i = nl;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) return -1;
      i = end + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      for (i++; i < text.length && text[i] !== ch; i++) if (text[i] === "\\") i++;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}
function applyGradleViteBundler(contents, enableVite = true, packageName = PACKAGE_NAME) {
  let stripped = contents.replace(blockPattern(GRADLE_BEGIN, GRADLE_END), "");
  stripped = stripped.replace(
    new RegExp(
      `\\n?${escapeRegExp(GRADLE_BUNDLE_MARKER)}\\ntasks\\.withType\\(com\\.facebook\\.react\\.tasks\\.BundleHermesCTask\\)\\.configureEach \\{\\n    outputs\\.upToDateWhen \\{ false \\}\\n\\}\\n?`
    ),
    ""
  );
  if (!enableVite) return stripped;
  const anchor = /^[ \t]*react\s*\{[ \t]*$/m.exec(stripped);
  if (!anchor) return stripped;
  const openBrace = stripped.indexOf("{", anchor.index);
  const closeBrace = findMatchingBrace(stripped, openBrace);
  const block = [
    GRADLE_BEGIN,
    `    def viteNativeDist = new File(new File(["node", "--print", "require.resolve('${packageName}/package.json')"].execute(null, rootDir).text.trim()).getParentFile(), "dist/node")`,
    `    cliFile = new File(viteNativeDist, "cli.js")`,
    `    bundleCommand = "bundle"`,
    `    // Lets expo-updates list assets without starting Metro.`,
    `    nodeExecutableAndArgs.set(nodeExecutableAndArgs.get() + ["--require", new File(viteNativeDist, "expo-updates-hook.cjs").absolutePath])`,
    GRADLE_END
  ].join("\n");
  let next;
  if (closeBrace < 0) {
    const at = anchor.index + anchor[0].length;
    next = `${stripped.slice(0, at)}
${block}${stripped.slice(at)}`;
  } else {
    const beforeClose = stripped.slice(0, closeBrace);
    const sep = beforeClose.endsWith("\n") ? "" : "\n";
    next = `${beforeClose}${sep}${block}
${stripped.slice(closeBrace)}`;
  }
  if (!next.includes(GRADLE_BUNDLE_MARKER)) {
    const tailSep = next.endsWith("\n") ? "" : "\n";
    next += `${tailSep}
${GRADLE_BUNDLE_MARKER}
tasks.withType(com.facebook.react.tasks.BundleHermesCTask).configureEach {
    outputs.upToDateWhen { false }
}
`;
  }
  return next;
}
function applyXcodeViteEnv(contents, enableVite = true, packageName = PACKAGE_NAME) {
  const stripped = contents.replace(
    new RegExp(`${escapeRegExp(XCODE_BEGIN)}[\\s\\S]*?${escapeRegExp(XCODE_END)}\\n?`),
    ""
  );
  if (!enableVite) return stripped;
  const block = [
    XCODE_BEGIN,
    `export CLI_PATH="$("$NODE_BINARY" --print "require('path').join(require('path').dirname(require.resolve('${packageName}/package.json')), 'dist/node/cli.js')")"`,
    `# Lets expo-updates list assets without starting Metro.`,
    `VITE_NATIVE_HOOK="$(dirname "$CLI_PATH")/expo-updates-hook.cjs"`,
    `if [ -f "$VITE_NATIVE_HOOK" ]; then export NODE_OPTIONS="--require \\"$VITE_NATIVE_HOOK\\" $NODE_OPTIONS"; fi`,
    `export BUNDLE_COMMAND="bundle"`,
    `# React Native has port 8081 compiled in. With another port, a debug app reads the server's address from ip.txt.`,
    `if [ "$WRAPPER_EXTENSION" = "app" ]; then`,
    `  case "$PLATFORM_NAME" in *simulator) VITE_NATIVE_HOST="localhost" ;; *) VITE_NATIVE_HOST="$VITE_NATIVE_LAN_IP" ;; esac`,
    `  VITE_NATIVE_IP_FILE="$CONFIGURATION_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/ip.txt"`,
    `  rm -f "$VITE_NATIVE_IP_FILE"`,
    `  case "$CONFIGURATION:$VITE_NATIVE_PORT" in`,
    `    *Debug*:[0-9]*) export SKIP_BUNDLING_METRO_IP=1; echo "$VITE_NATIVE_HOST:$VITE_NATIVE_PORT" > "$VITE_NATIVE_IP_FILE" ;;`,
    `  esac`,
    `fi`,
    XCODE_END,
    ""
  ].join("\n");
  const prefix = stripped.length > 0 && !stripped.endsWith("\n") ? `${stripped}
` : stripped;
  return `${prefix}${block}`;
}
function requireExpoConfigPlugins(projectRoot) {
  const anchors = [
    ...projectRoot ? [(0, import_node_path.join)(projectRoot, "package.json")] : [],
    (0, import_node_path.join)(process.cwd(), "package.json"),
    __importMetaUrl
  ];
  for (const anchor of anchors) {
    try {
      return (0, import_node_module.createRequire)(anchor)("expo/config-plugins");
    } catch {
    }
  }
  throw new Error("vite-native/expo requires `expo` (`expo/config-plugins`) to be installed");
}
var withViteNative = (config, options) => {
  if (options?.enabled !== void 0 && typeof options.enabled !== "boolean") {
    throw new Error(`vite-native/expo: \`enabled\` must be a boolean, got ${JSON.stringify(options.enabled)}`);
  }
  if (options?.packageName !== void 0 && (typeof options.packageName !== "string" || !options.packageName.trim())) {
    throw new Error(`vite-native/expo: \`packageName\` must be a non-empty string`);
  }
  const enabled = options?.enabled !== false;
  const packageName = options?.packageName ?? PACKAGE_NAME;
  const configPlugins = requireExpoConfigPlugins(config._internal?.projectRoot);
  let next = configPlugins.withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== "groovy") {
      throw new Error("vite-native: expected Groovy android/app/build.gradle");
    }
    cfg.modResults.contents = applyGradleViteBundler(cfg.modResults.contents, enabled, packageName);
    return cfg;
  });
  next = configPlugins.withDangerousMod(next, [
    "ios",
    async (cfg) => {
      const xcodeEnvPath = (0, import_node_path.join)(cfg.modRequest.platformProjectRoot, ".xcode.env.local");
      const existing = await (0, import_promises.readFile)(xcodeEnvPath, "utf8").catch(() => void 0);
      const updated = applyXcodeViteEnv(existing ?? "", enabled, packageName);
      if (updated !== (existing ?? "")) {
        await (0, import_promises.writeFile)(xcodeEnvPath, updated, "utf8");
      }
      return cfg;
    }
  ]);
  return next;
};
var expo_default = withViteNative;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  PACKAGE_NAME,
  applyGradleViteBundler,
  applyXcodeViteEnv,
  escapeRegExp,
  withViteNative
});
