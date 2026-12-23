// src/plugins/expo.ts
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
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
function applyGradleViteBundler(contents, enableVite = true, packageName = "vite-native") {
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
    `    cliFile = new File(new File(["node", "--print", "require.resolve('${packageName}/package.json')"].execute(null, rootDir).text.trim()).getParentFile(), "dist/node/cli.js")`,
    `    bundleCommand = "bundle"`,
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
function applyXcodeViteEnv(contents, enableVite = true, packageName = "vite-native") {
  const stripped = contents.replace(
    new RegExp(`${escapeRegExp(XCODE_BEGIN)}[\\s\\S]*?${escapeRegExp(XCODE_END)}\\n?`),
    ""
  );
  if (!enableVite) return stripped;
  const block = [
    XCODE_BEGIN,
    `export CLI_PATH="$("$NODE_BINARY" --print "require('path').join(require('path').dirname(require.resolve('${packageName}/package.json')), 'dist/node/cli.js')")"`,
    `export BUNDLE_COMMAND="bundle"`,
    XCODE_END,
    ""
  ].join("\n");
  const prefix = stripped.length > 0 && !stripped.endsWith("\n") ? `${stripped}
` : stripped;
  return `${prefix}${block}`;
}
function requireExpoConfigPlugins(projectRoot) {
  const anchors = [
    ...projectRoot ? [join(projectRoot, "package.json")] : [],
    join(process.cwd(), "package.json"),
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
  const packageName = options?.packageName ?? "vite-native";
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
  applyGradleViteBundler,
  applyXcodeViteEnv,
  withViteNative
};
