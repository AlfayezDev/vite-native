import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../support/fixtures.ts";

describe("Unit: Documentation & Benchmark Sync Checks", () => {
  test("every documented subpath export in docs/reference.md exists in package.json exports", () => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
      exports: Record<string, unknown>;
    };
    const referenceDoc = readFileSync(join(repoRoot, "docs/reference.md"), "utf8");
    const mentioned = [...referenceDoc.matchAll(/`vite-native\/([a-z0-9./-]+)`/g)].map((m) => `./${m[1]}`);
    expect(mentioned.length).toBeGreaterThanOrEqual(7);
    for (const subpath of new Set(mentioned)) {
      expect(subpath in pkg.exports).toBe(true);
    }
  });

  test("every CLI subcommand documented in docs/reference.md is handled by src/cli/index.ts", () => {
    const cliSource = readFileSync(join(repoRoot, "src/cli/index.ts"), "utf8");
    const referenceDoc = readFileSync(join(repoRoot, "docs/reference.md"), "utf8");
    for (const cmd of ["dev", "bundle", "build", "export", "android", "ios", "init", "doctor"]) {
      expect(referenceDoc).toContain(`vite-native ${cmd}`);
      expect(cliSource).toContain(`"${cmd}"`);
    }
  });

  test("README.md links resolve to real docs/ files and docs/performance.md aligns with benchmarks/results.json", () => {
    const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
    for (const docRel of ["docs/getting-started.md", "docs/guides.md", "docs/performance.md", "docs/reference.md"]) {
      expect(readme).toContain(`./${docRel}`);
      expect(existsSync(join(repoRoot, docRel))).toBe(true);
    }

    const results = JSON.parse(readFileSync(join(repoRoot, "benchmarks/results.json"), "utf8")) as {
      tiers: Array<{
        tier: string;
        viteNative: {
          release: { cold: { jsBundleMs: number }; warm: { jsBundle: { p50Ms: number } } };
          dev: { leafHmr: { p50Ms: number } };
        };
        metro: {
          release: { cold: { jsBundleMs: number }; warm: { jsBundle: { p50Ms: number } } };
          dev: { leafHmr: { p50Ms: number } };
        };
      }>;
    };
    const perfDoc = readFileSync(join(repoRoot, "docs/performance.md"), "utf8");
    const medium = results.tiers.find((t) => t.tier === "medium")!;
    expect(perfDoc).toContain(`${medium.viteNative.release.cold.jsBundleMs.toLocaleString("en-US")} ms`);
    expect(perfDoc).toContain(`${medium.metro.release.cold.jsBundleMs.toLocaleString("en-US")} ms`);
    expect(perfDoc).toContain(`${medium.viteNative.dev.leafHmr.p50Ms} ms`);
    expect(perfDoc).toContain(`${medium.metro.dev.leafHmr.p50Ms} ms`);
  });
});
