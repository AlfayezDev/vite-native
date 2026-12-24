import { expect, test } from "bun:test";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBenchmarkFixture } from "../../benchmarks/fixtures.ts";
import { repoRoot } from "../support/fixtures.ts";
import { removeExpo, runInBoth } from "../support/metro.ts";

for (const app of ["Expo", "React Native"])
  test(`code behaves as it does when Metro bundles it for ${app}`, async () => {
    const { root } = createBenchmarkFixture("starter");
    try {
      if (app !== "Expo") removeExpo(root);
      cpSync(join(repoRoot, "tests/support/language"), join(root, "language"), { recursive: true });
      const imported = readFileSync(join(root, "language/platform.js"), "utf8");
      const required = imported.replace(/^import .*\n/gm, "").replaceAll("export const", "const");
      writeFileSync(
        join(root, "language/platform-required.js"),
        `const everything = require("./platform-module");
const { Platform, Platform: Renamed, default: DefaultPlatform } = everything;
${required}
Object.assign(exports, { ran, values });
`,
      );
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
