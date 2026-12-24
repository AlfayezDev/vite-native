import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import vm from "node:vm";
import type { ViteNativeOptions } from "../../src/core/adapter.ts";
import { startNativeDevServer } from "../../src/core/dev-server.ts";
import { buildNativeBundle } from "../../src/core/hermes.ts";
import { reactNativeAdapter } from "../../src/react-native/adapter.ts";
import { repoRoot } from "./fixtures.ts";

type Results = Record<string, unknown>;

/** Runs a bundle, and returns the results its entry collected. */
async function run(js: string): Promise<Results> {
  const context = vm.createContext({ console, setTimeout, clearTimeout, performance });
  vm.runInContext(js, context);
  await vm.runInContext("globalThis.__done", context);
  return JSON.parse(vm.runInContext("JSON.stringify(globalThis.__results)", context) as string);
}

/** Uses the Metro of Expo's CLI, or that of React Native in an app without Expo. */
function bundleWithMetro(root: string, dev: boolean): string {
  const output = join(root, "metro.js");
  const fromRepo = createRequire(join(repoRoot, "package.json"));
  let args: string[];
  if (existsSync(join(root, "node_modules/expo"))) {
    const flags = { platform: "android", dev, minify: !dev, "entry-file": "parity-entry.js", "bundle-output": output };
    args = [fromRepo.resolve("expo/bin/cli"), "export:embed"];
    args.push(...Object.entries(flags).flatMap(([name, value]) => [`--${name}`, String(value)]));
  } else {
    const fromReactNative = createRequire(fromRepo.resolve("react-native/package.json"));
    const cli = createRequire(fromReactNative.resolve("@react-native/community-cli-plugin/package.json"));
    const options = {
      entry: "parity-entry.js",
      platform: "android",
      dev,
      minify: !dev,
      out: output,
      // What `react-native bundle` and the app ask for.
      unstable_transformProfile: "hermes-stable",
    };
    const script = `const Metro = require(${JSON.stringify(cli.resolve("metro"))});
Metro.loadConfig({ cwd: ${JSON.stringify(root)} }).then((config) => Metro.runBuild(config, ${JSON.stringify(options)}));`;
    // Not with `-e`, which Node also passes on to every worker that Metro forks.
    const file = join(root, "metro-build.js");
    writeFileSync(file, script);
    args = [file];
  }
  const env = { ...process.env, NODE_ENV: dev ? "development" : "production" };
  const result = spawnSync("node", args, { cwd: root, encoding: "utf8", env, timeout: 60_000 });
  if (result.status !== 0) throw new Error(`Metro failed: ${result.stderr || result.stdout}`);
  return readFileSync(output, "utf8");
}

/** Replaces the config of an Expo app with that of a React Native app without Expo. */
export function removeExpo(root: string): void {
  const config = createRequire(join(repoRoot, "package.json")).resolve("@react-native/metro-config");
  const preset = createRequire(createRequire(config).resolve("@react-native/metro-babel-transformer")).resolve(
    "@react-native/babel-preset",
  );
  rmSync(join(root, "node_modules/expo"));
  writeFileSync(join(root, "babel.config.js"), `module.exports = { presets: [${JSON.stringify(preset)}] };\n`);
  writeFileSync(
    join(root, "metro.config.js"),
    `const { getDefaultConfig, mergeConfig } = require(${JSON.stringify(config)});
module.exports = mergeConfig(getDefaultConfig(__dirname), {
  watchFolders: [${JSON.stringify(join(repoRoot, "node_modules"))}],
  cacheStores: [],
  maxWorkers: 1,
});\n`,
  );
}

/** Bundles `entry`, the code of a file, with Metro and with `vite-native`. */
export async function bundleInBoth(
  root: string,
  entry: string,
  dev: boolean,
  options: Partial<ViteNativeOptions> = {},
): Promise<{ metro: string; ours: string }> {
  writeFileSync(join(root, "parity-entry.js"), entry);
  const metro = bundleWithMetro(root, dev);

  const adapter = { ...reactNativeAdapter(), virtualEntry: () => `import "./parity-entry.js";\n` };
  if (!dev) {
    const release = await buildNativeBundle({
      ...options,
      root,
      platform: "android",
      dev: false,
      bytecode: false,
      adapter,
    });
    return { metro, ours: readFileSync(release.bundlePath, "utf8") };
  }
  const server = await startNativeDevServer({ ...options, root, port: 0, adapter });
  try {
    const response = await fetch(`${server.url}/index.bundle?platform=android&dev=true`);
    return { metro, ours: await response.text() };
  } finally {
    await server.close();
  }
}

/** Bundles a file that exports `results` and `done` with Metro and with `vite-native`, and runs both bundles. */
export async function runInBoth(
  root: string,
  file: string,
  dev: boolean,
  options: Partial<ViteNativeOptions> = {},
): Promise<{ metro: Results; ours: Results }> {
  const entry = `import { done, results } from ${JSON.stringify(file)};\nglobalThis.__results = results;\nglobalThis.__done = done;\n`;
  const { metro, ours } = await bundleInBoth(root, entry, dev, options);
  return { metro: await run(metro), ours: await run(ours) };
}
