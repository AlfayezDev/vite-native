import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodedMappings, TraceMap } from "@jridgewell/trace-mapping";
import { transformSync } from "esbuild";
import { isStrictModule, moveMappings } from "../../src/core/strict-mode.ts";
import { repoRoot } from "../support/fixtures.ts";

describe("Unit: strict mode per module", () => {
  test("isStrictModule follows Metro: files with the directive, and ES modules in Expo apps", () => {
    const expo = { root: repoRoot, strictModules: true };
    const bare = { ...expo, strictModules: false };
    expect(isStrictModule(`import a from "a";`, "a.js", bare)).toBe(false);
    expect(isStrictModule(`"use strict"; import a from "a";`, "a.js", bare)).toBe(true);
    expect(isStrictModule(`import a from "a";`, "a.js", expo)).toBe(true);
    expect(isStrictModule(`export const a = <T,>(b: T) => b;`, "a.tsx", expo)).toBe(true);
    expect(isStrictModule(`/** License */\n// note\n"use strict";\nexports.a = 1;`, "a.js", expo)).toBe(true);
    expect(isStrictModule(`"use client"; 'use strict'; exports.a = 1;`, "a.js", expo)).toBe(true);
    expect(isStrictModule(`exports.load = () => import("./export"); // export this`, "a.js", expo)).toBe(false);
    expect(isStrictModule(`exports.a = "use strict";`, "a.js", expo)).toBe(false);
  });

  test("moveMappings moves lines without changing where they point", () => {
    const file = join(repoRoot, "src/core/hermes.ts");
    const source = readFileSync(file, "utf8");
    const { map } = transformSync(source, { loader: "ts", sourcemap: true, sourcefile: file, minifyIdentifiers: true });
    const original = JSON.parse(map) as { version: 3; mappings: string; names: string[]; sources: string[] };
    const read = (mappings: string) => decodedMappings(new TraceMap({ ...original, mappings }));
    const lines = read(original.mappings);
    expect(lines.length).toBeGreaterThan(200);
    expect(original.names.length).toBeGreaterThan(50);

    // Blocks of 1 to 13 lines, the even ones after the odd ones, with an added line in between.
    const blocks: { from: number; to: number }[] = [];
    for (let from = 0; from < lines.length; from = blocks.at(-1)!.to) {
      blocks.push({ from, to: Math.min(lines.length, from + 1 + ((blocks.length * 5) % 13)) });
    }
    const order = [...blocks.filter((_, i) => i % 2), null, ...blocks.filter((_, i) => i % 2 === 0)];
    const expected = order.flatMap((block) => (block ? lines.slice(block.from, block.to) : [[]]));
    expect(read(moveMappings(original.mappings, order))).toEqual(expected);
  });
});
