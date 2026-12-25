import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

export const PACKAGE_NAME = "@alfayez-dev/vite-native";

export type ViteNativeExpoPluginOptions = {
  /** Enable Vite 8 / Rolldown bundler for Android Gradle and iOS Xcode builds (default `true`). */
  enabled?: boolean;
  /** Package name used by Gradle & Xcode to locate `dist/node/cli.js` (default `"@alfayez-dev/vite-native"`). */
  packageName?: string;
};

const GRADLE_BEGIN = "    // vite-native: Vite 8 / Rolldown bundler (generated, do not edit)";
const GRADLE_END = "    // vite-native: end of Vite 8 / Rolldown bundler";
const GRADLE_BUNDLE_MARKER = "// vite-native: disable stale Metro task caching on BundleHermesCTask.";
const XCODE_BEGIN = "# vite-native: Vite 8 / Rolldown bundler (generated, do not edit)";
const XCODE_END = "# vite-native: end of Vite 8 / Rolldown bundler";

export const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const blockPattern = (begin: string, end: string) =>
  new RegExp(`\\n?${escapeRegExp(begin)}[\\s\\S]*?${escapeRegExp(end)}`);

function findMatchingBrace(text: string, openIndex: number): number {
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

export function applyGradleViteBundler(contents: string, enableVite = true, packageName = PACKAGE_NAME): string {
  let stripped = contents.replace(blockPattern(GRADLE_BEGIN, GRADLE_END), "");
  stripped = stripped.replace(
    new RegExp(
      `\\n?${escapeRegExp(GRADLE_BUNDLE_MARKER)}\\ntasks\\.withType\\(com\\.facebook\\.react\\.tasks\\.BundleHermesCTask\\)\\.configureEach \\{\\n    outputs\\.upToDateWhen \\{ false \\}\\n\\}\\n?`,
    ),
    "",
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
    GRADLE_END,
  ].join("\n");

  let next: string;
  if (closeBrace < 0) {
    const at = anchor.index + anchor[0].length;
    next = `${stripped.slice(0, at)}\n${block}${stripped.slice(at)}`;
  } else {
    const beforeClose = stripped.slice(0, closeBrace);
    const sep = beforeClose.endsWith("\n") ? "" : "\n";
    next = `${beforeClose}${sep}${block}\n${stripped.slice(closeBrace)}`;
  }

  if (!next.includes(GRADLE_BUNDLE_MARKER)) {
    const tailSep = next.endsWith("\n") ? "" : "\n";
    next += `${tailSep}\n${GRADLE_BUNDLE_MARKER}\ntasks.withType(com.facebook.react.tasks.BundleHermesCTask).configureEach {\n    outputs.upToDateWhen { false }\n}\n`;
  }
  return next;
}

export function applyXcodeViteEnv(contents: string, enableVite = true, packageName = PACKAGE_NAME): string {
  const stripped = contents.replace(
    new RegExp(`${escapeRegExp(XCODE_BEGIN)}[\\s\\S]*?${escapeRegExp(XCODE_END)}\\n?`),
    "",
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
    "",
  ].join("\n");
  const prefix = stripped.length > 0 && !stripped.endsWith("\n") ? `${stripped}\n` : stripped;
  return `${prefix}${block}`;
}

export type ExpoConfigLike = Record<string, unknown> & {
  _internal?: { projectRoot?: string };
};

export type ExpoConfigPlugin<T> = (config: ExpoConfigLike, options?: T) => ExpoConfigLike;

type ConfigPluginsMod = {
  withAppBuildGradle: (
    config: ExpoConfigLike,
    action: (cfg: { modResults: { language: string; contents: string } } & ExpoConfigLike) => ExpoConfigLike,
  ) => ExpoConfigLike;
  withDangerousMod: (
    config: ExpoConfigLike,
    action: [
      string,
      (cfg: { modRequest: { platformProjectRoot: string } } & ExpoConfigLike) => Promise<ExpoConfigLike>,
    ],
  ) => ExpoConfigLike;
};

function requireExpoConfigPlugins(projectRoot?: string): ConfigPluginsMod {
  const anchors = [
    ...(projectRoot ? [join(projectRoot, "package.json")] : []),
    join(process.cwd(), "package.json"),
    import.meta.url,
  ];
  for (const anchor of anchors) {
    try {
      return createRequire(anchor)("expo/config-plugins") as ConfigPluginsMod;
    } catch {
      /* try next anchor */
    }
  }
  throw new Error("vite-native/expo requires `expo` (`expo/config-plugins`) to be installed");
}

export const withViteNative: ExpoConfigPlugin<ViteNativeExpoPluginOptions | undefined> = (config, options) => {
  if (options?.enabled !== undefined && typeof options.enabled !== "boolean") {
    throw new Error(`vite-native/expo: \`enabled\` must be a boolean, got ${JSON.stringify(options.enabled)}`);
  }
  if (options?.packageName !== undefined && (typeof options.packageName !== "string" || !options.packageName.trim())) {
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
      const xcodeEnvPath = join(cfg.modRequest.platformProjectRoot, ".xcode.env.local");
      const existing = await readFile(xcodeEnvPath, "utf8").catch(() => undefined);
      const updated = applyXcodeViteEnv(existing ?? "", enabled, packageName);
      if (updated !== (existing ?? "")) {
        await writeFile(xcodeEnvPath, updated, "utf8");
      }
      return cfg;
    },
  ]);

  return next;
};

export default withViteNative;
