import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { WORKLET_PREFILTER_RE } from "../../src/react-native/babel-compat.ts";

const plugin = readFileSync(createRequire(import.meta.url).resolve("react-native-worklets/plugin"), "utf8");

function namesIn(set: string): string[] {
  const list = new RegExp(`\\b${set} = /\\* @__PURE__ \\*/ new Set\\(\\[([^\\]]*)\\]`).exec(plugin)![1]!;
  return [...list.matchAll(/^\s*"(\w+)"|\["(\w+)"/gm)].map((match) => match[1] ?? match[2]!);
}

test("the Worklets plugin gets every file that it would change", () => {
  const code = [
    ...[...namesIn("gestureHandlerObjectHooks"), "useAnimatedScrollHandler"].map(
      (name) => `${name}({ onUpdate() {} })`,
    ),
    ...namesIn("reanimatedFunctionHooks").map((name) => `${name}(() => {})`),
    ...namesIn("gestureHandlerGestureObjects").map((name) => `Gesture\n  .${name}().onEnd(() => {})`),
    ...namesIn("LayoutAnimationsCallbacks").map((name) => `FadeIn.duration(1).${name}(() => {})`),
    "function f() { 'worklet'; }",
    "class A { __workletClass = true; }",
  ];
  expect(code.length).toBeGreaterThan(45);
  expect(code.filter((text) => !WORKLET_PREFILTER_RE.test(text))).toEqual([]);
});
