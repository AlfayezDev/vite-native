import { describe, expect, test } from "bun:test";
import vm from "node:vm";
import { transformSync as esbuildTransformSync } from "esbuild";
import {
  extractStaticRequires,
  findTryGuardedRequires,
  rewriteDynamicImportsForHermes,
} from "../../src/core/dev-bundle.ts";
import {
  applyMetroExports,
  applyMetroExportsToBundle,
  METRO_EXPORTS_RUNTIME,
  readModuleSyntax,
} from "../../src/core/module-interop.ts";
import { isFlowFile, needsLoopBlockScoping } from "../../src/core/transform.ts";
import { loadRolldownForTest, repoRoot } from "../support/fixtures.ts";

function simulateHermesLegacyForLet(code: string): string {
  return code.replace(/for\s*\(\s*let\s+([A-Za-z_$][\w$]*)\s+of\b/g, "var $1; for ($1 of");
}

describe("Unit: Hermes mutation oracles & require scanner", () => {
  test("Hermes single-slot for-let mutation proof: esbuild __copyProps", () => {
    const src = `export const key = "collide"; export * from "./star";`;
    const star = { alpha: () => "ALPHA", beta: () => "BETA" };
    const cjs = esbuildTransformSync(src, { format: "cjs", target: "es2022" }).code;
    expect(cjs).toContain("for (let key2 of __getOwnPropNames(from))");

    const broken = { exports: {} as Record<string, unknown> };
    vm.runInNewContext(simulateHermesLegacyForLet(cjs), {
      module: broken,
      exports: broken.exports,
      require: () => star,
    });
    expect((broken.exports.alpha as () => string)()).toBe("BETA");

    const { exports } = readModuleSyntax(src, "a.js", { root: repoRoot, babelPreset: "expo" });
    const patched = METRO_EXPORTS_RUNTIME + applyMetroExports(cjs, exports);
    const fixed = { exports: {} as Record<string, () => string> };
    vm.runInNewContext(simulateHermesLegacyForLet(patched), {
      module: fixed,
      exports: fixed.exports,
      require: () => star,
    });
    expect(fixed.exports.alpha!()).toBe("ALPHA");
    expect(fixed.exports.beta!()).toBe("BETA");
  });

  test("Hermes single-slot for-let mutation proof: Rolldown __copyProps", async () => {
    const rolldown = loadRolldownForTest();
    const bundle = await rolldown({
      input: "\0entry",
      cwd: process.cwd(),
      platform: "neutral",
      plugins: [
        {
          name: "inline-copy-props",
          resolveId: (id: string) => id,
          load: (id: string) => {
            if (id === "\0entry") return `import * as m from "\0star"; globalThis.__RES = [m.a(), m.b()];`;
            if (id === "\0star") return `export * from "\0cjs";`;
            if (id === "\0cjs") return `module.exports = { a() { return "A"; }, b() { return "B"; } };`;
            return null;
          },
        },
      ],
    });
    const { output } = await bundle.generate({ format: "iife", minify: false });
    await bundle.close();
    const first = output[0];
    expect(first?.type).toBe("chunk");
    const raw = first?.type === "chunk" ? first.code : "";
    expect(raw).toContain("var __copyProps");

    const broken: Record<string, unknown> = {};
    broken.globalThis = broken;
    vm.runInNewContext(simulateHermesLegacyForLet(raw), broken);
    expect(broken.__RES).toEqual(["B", "B"]);

    const patched = await applyMetroExportsToBundle(raw, async () => undefined);
    const fixed: Record<string, unknown> = {};
    fixed.globalThis = fixed;
    vm.runInNewContext(simulateHermesLegacyForLet(patched), fixed);
    expect(fixed.__RES).toEqual(["A", "B"]);
  });

  test("needsLoopBlockScoping distinguishes captured closures from plain loops", () => {
    expect(needsLoopBlockScoping(`for (let k of arr) fns.push(() => k);`)).toBe(true);
    expect(needsLoopBlockScoping(`for (let i = 0; i < 3; i++) items.push({ onPress() { return i; } });`)).toBe(true);
    expect(
      needsLoopBlockScoping(`for (let i = 0; i < n; i++) { const row = rows[i]; row.sort((a, b) => a - b); }`),
    ).toBe(false);
    expect(needsLoopBlockScoping(`for (const item of items) { arr.map((item) => item.id); }`)).toBe(false);
    expect(needsLoopBlockScoping(`for (var i = 0; i < 10; i++) arr.map(x => x + 1);`)).toBe(false);
  });

  test("extractStaticRequires handles spreads, regexes with quotes, null-byte escapes, and ignores comments/strings", () => {
    const sample = `
      const a = require("./a.ts");
      const trimmed = val.replace(/^["']|["']$/g, "");
      const b = { ...require("./b.js").x };
      const c = obj.require("./ignored.js");
      // require("./comment.js")
      const d = "require('./str.js')";
      const re = /require\\(["'].*["']\\)/;
      const e = require("\\0virtual:mod");
    `;
    expect(extractStaticRequires(sample)).toEqual(["./a.ts", "./b.js", "\0virtual:mod"]);
  });

  test("findTryGuardedRequires marks only require() calls inside try blocks as optional", () => {
    const code = `
      const requiredPkg = require("always-present");
      let opt;
      try {
        opt = require("optional-native-sdk").init;
      } catch {
        opt = () => {};
      }
      export { requiredPkg, opt };
    `;
    const guarded = findTryGuardedRequires(code, "t.js");
    expect(guarded.has("optional-native-sdk")).toBe(true);
    expect(guarded.has("always-present")).toBe(false);
  });

  test("isFlowFile catches stray Flow parameter annotations in .js without @flow while skipping valid JS", () => {
    const strayFlow = `export class Modal { componentDidUpdate(prevProps: ModalPropsType) { return prevProps; } }`;
    expect(isFlowFile("/app/node_modules/pkg/Modal.js", strayFlow)).toBe(true);

    const validJs = `export function ok(obj) { return fn({ key: Value }); }`;
    expect(isFlowFile("/app/node_modules/pkg/ok.js", validJs)).toBe(false);
  });

  test("rewriteDynamicImportsForHermes lowers ES import() to Hermes-safe Promise + require()", () => {
    const src = `async function load() { const { foo } = await import("./lazy"); return foo; }`;
    const out = rewriteDynamicImportsForHermes(src, "mod.js");
    expect(out).not.toContain(`import("./lazy")`);
    expect(out).toContain(`require("./lazy")`);
    expect(out).toContain(`Promise.resolve().then`);
    expect(extractStaticRequires(out)).toContain("./lazy");
  });
});
