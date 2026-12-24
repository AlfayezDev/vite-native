import { expect, test } from "bun:test";
import { cpSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBenchmarkFixture } from "../../benchmarks/fixtures.ts";
import { repoRoot } from "../support/fixtures.ts";
import { runInBoth } from "../support/metro.ts";

test("code behaves as it does when Metro bundles it", async () => {
  const { root } = createBenchmarkFixture("starter");
  try {
    cpSync(join(repoRoot, "tests/support/language"), join(root, "language"), { recursive: true });
    // Metro does not read it. TypeScript compiles class fields differently for a target this old.
    writeFileSync(
      join(root, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { target: "ES6", jsx: "react-jsx" } }),
    );
    for (const dev of [false, true]) {
      const { metro, ours } = await runInBoth(root, "./language/features", dev);
      expect({ dev, ...ours }).toEqual({ dev, ...metro });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 120_000);
