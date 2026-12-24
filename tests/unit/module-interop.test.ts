import { describe, expect, test } from "bun:test";
import { readModuleSyntax } from "../../src/core/module-interop.ts";
import { repoRoot } from "../support/fixtures.ts";

const read = (code: string, babelPreset: "expo" | "react-native" = "expo") =>
  readModuleSyntax(code, "a.tsx", { root: repoRoot, babelPreset });

describe("Unit: module syntax", () => {
  test("files with the directive are strict, and ES modules in Expo apps", () => {
    expect(read(`import a from "a";`, "react-native").isStrict).toBe(false);
    expect(read(`"use strict"; import a from "a";`, "react-native").isStrict).toBe(true);
    expect(read(`import a from "a";`).isStrict).toBe(true);
    expect(read(`export const a = <T,>(b: T) => b;`).isStrict).toBe(true);
    expect(read(`/** License */\n// note\n"use strict";\nexports.a = 1;`).isStrict).toBe(true);
    expect(read(`"use client"; 'use strict'; exports.a = 1;`).isStrict).toBe(true);
    expect(read(`exports.load = () => import("./export"); // export this`).isStrict).toBe(false);
    expect(read(`exports.a = "use strict";`).isStrict).toBe(false);
  });

  test("exports are listed in the order of the Babel preset", () => {
    const code = `
      export type { T } from "./types";
      export async function load() {}
      export const { b, nested: [c] } = value;
      export default function Component() {}
      import { imported } from "./imported";
      export { imported, value as "a name" };
      export { again } from "./again";
      export * as all from "./all";
      export * from "./star";
      export interface Props {}
    `;
    const expo = read(code).exports;
    expect(expo.names).toEqual(["default", "again", "load", "b", "c", "imported", "a name", "all"]);
    expect([...expo.writable]).toEqual(["load"]);
    expect(expo.stars).toEqual(["./star"]);
    const bare = read(code, "react-native").exports;
    expect(bare.names).toEqual(["a name", "again", "all", "b", "c", "default", "imported", "load"]);
    expect([...bare.writable].sort()).toEqual(["a name", "b", "c", "default", "load"]);
    expect([...read(code).imports].sort()).toEqual(["./again", "./all", "./imported", "./star", "./types"]);
  });
});
