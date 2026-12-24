import { expect, test } from "bun:test";
import { matchesHookFilter } from "../../src/core/hook-filter.ts";

test("plugin filters take patterns, lists, globs and text", () => {
  const file = "/app/src/logo.svg";
  const cases: [filter: object | undefined, isWanted: boolean][] = [
    [undefined, true],
    [{ id: /\.svg$/ }, true],
    [{ id: /\.svg$/g }, true],
    [{ id: [/\.png$/, /\.svg$/] }, true],
    [{ id: "**/*.svg" }, true],
    [{ id: "**/*.png" }, false],
    [{ id: { include: [/\.svg$/], exclude: "**/src/**" } }, false],
    [{ id: { exclude: /node_modules/ } }, true],
    [{ code: "use worklet" }, true],
    [{ code: ["use client", /worklet/] }, true],
    [{ code: { exclude: "worklet" } }, false],
    [{ id: /\.svg$/, code: "missing" }, false],
  ];
  for (const [filter, isWanted] of cases) {
    expect([filter, matchesHookFilter(filter, file, '"use worklet";')]).toEqual([filter, isWanted]);
    expect([filter, matchesHookFilter(filter, file, '"use worklet";')]).toEqual([filter, isWanted]);
  }
});
