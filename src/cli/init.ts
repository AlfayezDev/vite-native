import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { applyGradleViteBundler, applyXcodeViteEnv, PACKAGE_NAME } from "../plugins/expo.ts";

const VITE_CONFIGS = ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"];
const APP_CONFIGS = ["app.config.ts", "app.config.js", "app.config.mjs", "app.config.cjs"];

const NEW_VITE_CONFIG = `import { defineConfig } from "vite";
import { viteNative } from "${PACKAGE_NAME}/vite";

export default defineConfig({
  plugins: [viteNative()],
});
`;

function parseAppJson(text: string): { expo?: { plugins?: unknown[] } } {
  try {
    return JSON.parse(text);
  } catch (error) {
    console.error(`vite-native init: app.json is not valid JSON. ${(error as Error).message}`);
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
      const json = parseAppJson(text);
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

  for (const action of actions) console.log(`  + ${action}`);
  if (actions.length === 0) console.log("vite-native init: nothing to change");
  return 0;
}
