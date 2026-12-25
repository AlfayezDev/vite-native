import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { hasInstalledPackage } from "../core/installed.ts";
import { applyGradleViteBundler, applyXcodeViteEnv, escapeRegExp, PACKAGE_NAME } from "../plugins/expo.ts";
import { convertScripts, metroScripts } from "./scripts.ts";

const VITE_CONFIGS = ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"];
const APP_CONFIGS = ["app.config.ts", "app.config.js", "app.config.mjs", "app.config.cjs"];

const NEW_VITE_CONFIG = `import { defineConfig } from "vite";
import { viteNative } from "${PACKAGE_NAME}/vite";

export default defineConfig({
  plugins: [viteNative()],
});
`;

type ConfigEdit = { name: string; module: string; create: string; append: string; byHand: string };

const METRO_CONFIG: ConfigEdit = {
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
  byHand: `Put \`webOnly()\` from "${PACKAGE_NAME}/metro" around the config`,
};

const REACT_NATIVE_CONFIG: ConfigEdit = {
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
  byHand: `Add \`commands\` from "${PACKAGE_NAME}/commands" to \`commands\``,
};

function parseJson<T>(file: string, text: string): T {
  try {
    return JSON.parse(text);
  } catch (error) {
    console.error(`vite-native init: ${file} is not valid JSON. ${(error as Error).message}`);
    process.exit(1);
  }
}

export function runInit(projectRoot: string, args: readonly string[] = []): number {
  const root = resolve(projectRoot);
  const actions: string[] = [];

  const patch = (file: string, action: string, edit: (text: string) => string) => {
    const path = join(root, file);
    const before = existsSync(path) ? readFileSync(path, "utf8") : "";
    const after = edit(before);
    if (after === before) return;
    writeFileSync(path, after);
    actions.push(action);
  };

  const appConfig = APP_CONFIGS.find((file) => existsSync(join(root, file)));
  if (appConfig) {
    const configs = [appConfig, "app.json"].filter((file) => existsSync(join(root, file)));
    if (!configs.some((file) => readFileSync(join(root, file), "utf8").includes(PACKAGE_NAME))) {
      console.log(`  ! Add "${PACKAGE_NAME}" to \`plugins\` in ${appConfig} yourself`);
    }
  } else if (existsSync(join(root, "app.json"))) {
    patch("app.json", `Added "${PACKAGE_NAME}" to the plugins in app.json`, (text) => {
      const json = parseJson<{ expo?: { plugins?: unknown[] } }>("app.json", text);
      const plugins = json.expo?.plugins ?? [];
      if (!json.expo || plugins.some((plugin) => [plugin].flat()[0] === PACKAGE_NAME)) return text;
      json.expo.plugins = [...plugins, PACKAGE_NAME];
      return `${JSON.stringify(json, null, 2)}\n`;
    });
  }
  if (existsSync(join(root, "android/app/build.gradle"))) {
    patch("android/app/build.gradle", "Set cliFile and bundleCommand in android/app/build.gradle", (text) =>
      applyGradleViteBundler(text, true),
    );
  }
  if (existsSync(join(root, "ios"))) {
    patch("ios/.xcode.env.local", "Set CLI_PATH and BUNDLE_COMMAND in ios/.xcode.env.local", (text) =>
      applyXcodeViteEnv(text, true),
    );
  }
  if (args.includes("--vite-config") && !VITE_CONFIGS.some((file) => existsSync(join(root, file)))) {
    patch("vite.config.ts", "Created vite.config.ts", () => NEW_VITE_CONFIG);
  }

  const packageText = existsSync(join(root, "package.json")) ? readFileSync(join(root, "package.json"), "utf8") : "{}";
  const { type, scripts = {} } = parseJson<{ type?: string; scripts?: Record<string, string> }>(
    "package.json",
    packageText,
  );

  const extendConfig = ({ name, module, create, append, byHand }: ConfigEdit) => {
    const existing = ["js", "cjs", "mjs", "ts"].map((ext) => `${name}.${ext}`).find((it) => existsSync(join(root, it)));
    const file = existing ?? `${name}.${type === "module" ? "cjs" : "js"}`;
    patch(file, `${existing ? "Changed" : "Created"} ${file}`, (text) => {
      if (text.includes(module)) return text;
      if (!existing) return create;
      if (text.includes("module.exports")) return text + append;
      console.log(`  ! ${byHand} in ${file} yourself`);
      return text;
    });
  };

  if (hasInstalledPackage(root, "expo")) {
    const converted = convertScripts(scripts);
    const changed = Object.keys(scripts).filter((name) => converted[name] !== scripts[name]);
    patch("package.json", `Changed scripts in package.json: ${changed.join(", ")}`, (text) =>
      changed.reduce((result, name) => {
        const [key, before] = [name, scripts[name]].map((it) => escapeRegExp(JSON.stringify(it)));
        const after = JSON.stringify(converted[name]);
        return result.replace(new RegExp(`(${key}\\s*:\\s*)${before}`), (_, start: string) => start + after);
      }, text),
    );
    const left = metroScripts(converted);
    if (left.length > 0) console.log(`  ! Scripts in package.json that still use Metro: ${left.join(", ")}`);
    extendConfig(METRO_CONFIG);
  } else {
    extendConfig(REACT_NATIVE_CONFIG);
  }

  if (existsSync(join(root, ".gitignore"))) {
    patch(".gitignore", "Added .vite-native to .gitignore", (text) =>
      /^\/?\.vite-native\b/m.test(text) ? text : `${text.trimEnd()}\n\n# vite-native\n.vite-native/\n`.trimStart(),
    );
  }

  for (const action of actions) console.log(`  + ${action}`);
  if (actions.length === 0) console.log("vite-native init: nothing to change");
  return 0;
}
