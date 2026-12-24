import { expect, test } from "bun:test";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBenchmarkFixture } from "../../benchmarks/fixtures.ts";
import { repoRoot } from "../support/fixtures.ts";
import { removeExpo, runInBoth } from "../support/metro.ts";

/** Listed in "Differences From Metro" of docs/guides.md. */
function knownDifferences(app: string, dev: boolean): string[] {
  const names: string[] = [];
  if (!dev) names.push("own calls to a replaced export");
  if (app === "Expo") return names;
  names.push("imports of what a CommonJS module inherits, hides or gets later", "the namespace of CommonJS");
  if (!dev)
    names.push(
      ...["constant", "changing", "renamed", "listed", "default"].map((name) => `replacing the export ${name}`),
    );
  return names;
}

for (const app of ["Expo", "React Native"])
  test(`code behaves as it does when Metro bundles it for ${app}`, async () => {
    const { root } = createBenchmarkFixture("starter");
    try {
      cpSync(join(repoRoot, "tests/support/language"), join(root, "language"), { recursive: true });
      if (app === "Expo") {
        const config = JSON.parse(readFileSync(join(root, "app.json"), "utf8")) as { expo: object };
        const expo = { ...config.expo, experiments: { reactCompiler: true } };
        writeFileSync(join(root, "app.json"), JSON.stringify({ expo }));
      } else {
        removeExpo(root);
        writeFileSync(join(root, "language/expo-only.tsx"), "export const values = {};\n");
      }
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
        for (const name of knownDifferences(app, dev)) {
          expect(Object.keys(ours)).toContain(name);
          expect(ours[name]).not.toEqual(metro[name]);
          delete ours[name];
          delete metro[name];
        }
        expect({ dev, ...ours }).toEqual({ dev, ...metro });
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);
