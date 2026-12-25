import {
  buildNativeBundle
} from "./chunk-G4SLGEVW.js";
import {
  createExpoUpdatesEmbeddedManifest
} from "./chunk-4M3FS5S4.js";
import {
  assertNativePlatform
} from "./chunk-E73TPFPB.js";

// src/cli/flags.ts
function readFlag(args, name) {
  const at = args.findIndex((arg) => arg === name || arg.startsWith(`${name}=`));
  if (at < 0) return void 0;
  return args[at] === name ? args[at + 1] : args[at].slice(name.length + 1);
}
function readBoolFlag(args, name, defaultValue) {
  if (args.includes(`--no-${name.slice(2)}`)) return false;
  if (!args.some((arg) => arg === name || arg.startsWith(`${name}=`))) return defaultValue;
  return readFlag(args, name) !== "false";
}

// src/cli/export.ts
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
async function exportNativeUpdate(options) {
  const root = resolve(options.root);
  const platforms = options.platforms ?? ["android", "ios"];
  const outputDir = resolve(root, options.outputDir ?? "dist");
  const bytecode = options.bytecode ?? true;
  mkdirSync(outputDir, { recursive: true });
  const assetsOutDir = join(outputDir, "assets");
  mkdirSync(assetsOutDir, { recursive: true });
  const fileMetadata = {};
  const assetMap = {};
  const embeddedManifestPaths = {};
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
      resetCache: options.resetCache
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
    const seenPaths = /* @__PURE__ */ new Set();
    const platformAssets = [];
    for (const asset of built.discoveredAssets) {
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
        ...asset.width !== void 0 ? { width: asset.width } : {},
        ...asset.height !== void 0 ? { height: asset.height } : {}
      };
    }
    fileMetadata[platform] = {
      bundle: relBundlePath,
      assets: platformAssets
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
  const metadata = {
    version: 0,
    bundler: "metro",
    fileMetadata
  };
  const metadataPath = join(outputDir, "metadata.json");
  const assetMapPath = join(outputDir, "assetmap.json");
  writeFileSync(metadataPath, `${JSON.stringify(metadata, null, 2)}
`);
  writeFileSync(assetMapPath, `${JSON.stringify(assetMap, null, 2)}
`);
  return { outputDir, metadataPath, assetMapPath, metadata, embeddedManifestPaths };
}
async function runExportCli(root, args) {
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
  const platforms = rawPlat === "all" ? ["android", "ios"] : [assertNativePlatform(rawPlat, "vite-native export")];
  const result = await exportNativeUpdate({
    root,
    platforms,
    outputDir: readFlag(args, "--output-dir"),
    bytecode: !args.includes("--no-bytecode"),
    entryFile: readFlag(args, "--entry-file"),
    resetCache: args.includes("--reset-cache"),
    embeddedManifestDir: readFlag(args, "--embedded-manifest")
  });
  const summary = platforms.map((p) => {
    const m = result.metadata.fileMetadata[p];
    return `${p}: ${m?.bundle ?? "?"} (${m?.assets.length ?? 0} assets)`;
  }).join(" · ");
  console.log(`vite-native export -> ${result.outputDir} (${summary})`);
  return 0;
}

// src/plugins/expo.ts
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join as join2 } from "node:path";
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
    ...projectRoot ? [join2(projectRoot, "package.json")] : [],
    join2(process.cwd(), "package.json"),
    import.meta.url
  ];
  for (const anchor of anchors) {
    try {
      return createRequire(anchor)("expo/config-plugins");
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
      const xcodeEnvPath = join2(cfg.modRequest.platformProjectRoot, ".xcode.env.local");
      const existing = await readFile(xcodeEnvPath, "utf8").catch(() => void 0);
      const updated = applyXcodeViteEnv(existing ?? "", enabled, packageName);
      if (updated !== (existing ?? "")) {
        await writeFile(xcodeEnvPath, updated, "utf8");
      }
      return cfg;
    }
  ]);
  return next;
};

export {
  readFlag,
  readBoolFlag,
  exportNativeUpdate,
  runExportCli,
  PACKAGE_NAME,
  applyGradleViteBundler,
  applyXcodeViteEnv,
  withViteNative
};
