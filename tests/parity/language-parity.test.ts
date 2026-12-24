import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import vm from "node:vm";
import { createBenchmarkFixture } from "../../benchmarks/fixtures.ts";
import { startNativeDevServer } from "../../src/core/dev-server.ts";
import { buildNativeBundle } from "../../src/core/hermes.ts";
import { repoRoot } from "../support/fixtures.ts";

/** Runs a bundle, and returns what `features.ts` recorded. */
async function run(js: string): Promise<Record<string, unknown>> {
  const context = vm.createContext({ console, setTimeout, clearTimeout, performance });
  vm.runInContext(js, context);
  await vm.runInContext("globalThis.__done", context);
  return JSON.parse(vm.runInContext("JSON.stringify(globalThis.__results)", context) as string);
}

test("code behaves as it does when Metro bundles it", async () => {
  const { root } = createBenchmarkFixture("starter");
  try {
    cpSync(join(repoRoot, "tests/support/language"), join(root, "language"), { recursive: true });
    writeFileSync(
      join(root, "language-entry.js"),
      `import { done, results } from "./language/features";\nglobalThis.__results = results;\nglobalThis.__done = done;\n`,
    );
    // Metro does not read it. TypeScript compiles class fields differently for a target this old.
    writeFileSync(
      join(root, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { target: "ES6", jsx: "react-jsx" } }),
    );

    const metro = async (dev: boolean) => {
      const output = join(root, `metro-${dev}.js`);
      const expo = createRequire(join(repoRoot, "package.json")).resolve("expo/bin/cli");
      const flags = {
        platform: "android",
        dev,
        minify: !dev,
        "entry-file": "language-entry.js",
        "bundle-output": output,
      };
      const args = Object.entries(flags).flatMap(([name, value]) => [`--${name}`, String(value)]);
      const result = spawnSync("node", [expo, "export:embed", ...args], { cwd: root, encoding: "utf8" });
      if (result.status !== 0) throw new Error(`Metro failed:\n${result.stderr || result.stdout}`);
      return run(readFileSync(output, "utf8"));
    };
    const adapter = { name: "language", virtualEntry: () => `import "./language-entry.js";\n` };

    const release = await buildNativeBundle({ root, platform: "android", dev: false, bytecode: false, adapter });
    expect(await run(readFileSync(release.bundlePath, "utf8"))).toEqual(await metro(false));

    const server = await startNativeDevServer({ root, port: 0, adapter });
    try {
      const response = await fetch(`${server.url}/index.bundle?platform=android&dev=true`);
      expect(await run(await response.text())).toEqual(await metro(true));
    } finally {
      await server.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 120_000);
