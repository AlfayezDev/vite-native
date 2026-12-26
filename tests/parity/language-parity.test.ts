import { expect, test } from "bun:test";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBenchmarkFixture } from "../../benchmarks/fixtures.ts";
import { onWindows, repoRoot } from "../support/fixtures.ts";
import { bundleInBoth, removeExpo, runInBoth } from "../support/metro.ts";

/** Listed in "Differences from Metro" of docs/guides.md. */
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
  test.skipIf(onWindows)(
    `code behaves as it does when Metro bundles it for ${app}`,
    async () => {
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
    },
    120_000,
  );

/** Reaches React Native's `Platform` in every way that a preset follows. Each arm is named after its platform. */
const PLATFORM_CODE = `import { Platform } from "react-native";
import { Platform as Renamed } from "react-native";
import * as RN from "react-native";
import Deep from "react-native/Libraries/Utilities/Platform";
import { Platform as Other } from "./language/platform-module";
const arm = (name) => globalThis.seen.push(name);
const { Platform: Required } = require("react-native");
globalThis.seen = [];
Platform.select({ ios: arm("named ios"), android: arm("named android") });
Renamed.select({ ios: arm("renamed ios"), android: arm("renamed android") });
RN.Platform.select({ ios: arm("namespace ios"), native: arm("namespace native") });
Deep.select({ ios: arm("file ios"), default: arm("file default") });
Required.select({ ios: arm("required ios"), android: arm("required android") });
require("react-native").Platform.select({ ios: arm("direct ios"), android: arm("direct android") });
Other.select({ ios: arm("other ios"), android: arm("other android") });
globalThis.later = () => {
  const Platform = globalThis.unknown;
  return Platform.select({ ios: arm("local ios"), android: arm("local android") });
};
`;

for (const app of ["Expo", "React Native"])
  test.skipIf(onWindows)(
    `the same code for other platforms is left out for ${app}`,
    async () => {
      const { root } = createBenchmarkFixture("starter");
      try {
        cpSync(join(repoRoot, "tests/support/language"), join(root, "language"), { recursive: true });
        if (app !== "Expo") removeExpo(root);
        const find = (js: string) =>
          [...js.matchAll(/["'`]((?:\w+) (?:ios|android|native|default))["'`]/g)]
            .map((match) => match[1]!)
            // Expo's preset takes a variable of a function for React Native's, see `docs/guides.md`.
            .filter((arm) => app !== "Expo" || !arm.startsWith("local"));
        for (const dev of [false, true]) {
          const { metro, ours } = await bundleInBoth(root, PLATFORM_CODE, dev);
          expect({ dev, arms: find(ours) }).toEqual({ dev, arms: find(metro) });
          expect(find(metro)).toContain("named android");
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    120_000,
  );
