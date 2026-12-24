import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import vm from "node:vm";
import type { ViteNativeOptions } from "../../src/core/adapter.ts";
import { startNativeDevServer } from "../../src/core/dev-server.ts";
import { buildNativeBundle } from "../../src/core/hermes.ts";
import { repoRoot } from "./fixtures.ts";

type Results = Record<string, unknown>;

/** Runs a bundle, and returns the results its entry collected. */
async function run(js: string): Promise<Results> {
  const context = vm.createContext({ console, setTimeout, clearTimeout, performance });
  vm.runInContext(js, context);
  await vm.runInContext("globalThis.__done", context);
  return JSON.parse(vm.runInContext("JSON.stringify(globalThis.__results)", context) as string);
}

/** Bundles a file that exports `results` and `done` with Metro and with `vite-native`, and runs both bundles. */
export async function runInBoth(
  root: string,
  file: string,
  dev: boolean,
  options: Partial<ViteNativeOptions> = {},
): Promise<{ metro: Results; ours: Results }> {
  const entry = `import { done, results } from ${JSON.stringify(file)};\nglobalThis.__results = results;\nglobalThis.__done = done;\n`;
  writeFileSync(join(root, "parity-entry.js"), entry);

  const output = join(root, "metro.js");
  const flags = { platform: "android", dev, minify: !dev, "entry-file": "parity-entry.js", "bundle-output": output };
  const args = Object.entries(flags).flatMap(([name, value]) => [`--${name}`, String(value)]);
  const expo = createRequire(join(repoRoot, "package.json")).resolve("expo/bin/cli");
  const result = spawnSync("node", [expo, "export:embed", ...args], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`Metro failed: ${(result.stderr || result.stdout).split("\n")[0]}`);
  const metro = await run(readFileSync(output, "utf8"));

  const adapter = { name: "parity", virtualEntry: () => `import "./parity-entry.js";\n` };
  if (!dev) {
    const release = await buildNativeBundle({
      ...options,
      root,
      platform: "android",
      dev: false,
      bytecode: false,
      adapter,
    });
    return { metro, ours: await run(readFileSync(release.bundlePath, "utf8")) };
  }
  const server = await startNativeDevServer({ ...options, root, port: 0, adapter });
  try {
    const response = await fetch(`${server.url}/index.bundle?platform=android&dev=true`);
    return { metro, ours: await run(await response.text()) };
  } finally {
    await server.close();
  }
}
