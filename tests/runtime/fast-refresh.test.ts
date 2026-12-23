import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { transformSync as esbuildTransformSync } from "esbuild";
import { devRuntimePrelude } from "../../src/core/dev-bundle.ts";
import { transformReactFastRefreshOxc } from "../../src/core/oxc.ts";
import type { DevRuntimeApplyFn } from "../../src/types/protocol.ts";

const require = createRequire(import.meta.url);
const reactRefreshRuntimePath = join(
  dirname(require.resolve("react-refresh/runtime")),
  "cjs/react-refresh-runtime.development.js",
);
const reactRefreshRuntimeSource = readFileSync(reactRefreshRuntimePath, "utf8");

type RefreshRuntime = {
  injectIntoGlobalHook(globalObj: unknown): void;
  register(type: unknown, id: string): void;
  createSignatureFunctionForTransform(): unknown;
  isLikelyComponentType(type: unknown): boolean;
  getFamilyByType(type: unknown): unknown;
  performReactRefresh(): void;
};

function compileUserModuleToCjs(filename: string, tsxSource: string): string {
  const oxc = transformReactFastRefreshOxc(filename, tsxSource, { dev: true, refresh: true });
  expect(oxc).not.toBeNull();
  return esbuildTransformSync(oxc!.code, {
    loader: "js",
    format: "cjs",
    target: "es2022",
    sourcefile: filename,
  }).code;
}

function createFastRefreshSandbox(entryId: string) {
  let performRefreshCount = 0;
  const fullRefreshReasons: string[] = [];
  const sandbox: Record<string, unknown> = {
    console,
    process: { env: { NODE_ENV: "development" } },
  };
  sandbox.globalThis = sandbox;
  sandbox.global = sandbox;

  const ctx = vm.createContext(sandbox);
  const refreshMod = { exports: {} as RefreshRuntime };
  const loadRefresh = vm.runInContext(`(function(exports, module) {\n${reactRefreshRuntimeSource}\n})`, ctx) as (
    exports: unknown,
    module: unknown,
  ) => void;
  loadRefresh(refreshMod.exports, refreshMod);
  const ReactRefreshRuntime = refreshMod.exports;

  ReactRefreshRuntime.injectIntoGlobalHook(sandbox);
  sandbox.__ReactRefresh = {
    performFullRefresh(reason: string) {
      fullRefreshReasons.push(reason);
    },
    createSignatureFunctionForTransform: ReactRefreshRuntime.createSignatureFunctionForTransform,
    isLikelyComponentType: ReactRefreshRuntime.isLikelyComponentType,
    getFamilyByType: ReactRefreshRuntime.getFamilyByType,
    register: ReactRefreshRuntime.register,
    performReactRefresh() {
      performRefreshCount++;
      ReactRefreshRuntime.performReactRefresh();
    },
  };

  vm.runInContext(devRuntimePrelude(true, entryId, true), ctx);

  const define = sandbox.__vn_define as (id: string, factory: unknown, deps: Record<string, string>) => void;
  const load = sandbox.__vn_require as (id: string) => Record<string, unknown>;
  const apply = sandbox.__vn_apply as DevRuntimeApplyFn;

  const evalDefine = (id: string, code: string, deps: Record<string, string>) => {
    const factory = vm.runInContext(
      `(function(require, exports, module, __filename, __dirname, $RefreshReg$, $RefreshSig$) {\n${code}\n})`,
      ctx,
    );
    define(id, factory, deps);
  };

  evalDefine("react/jsx-dev-runtime", `exports.jsxDEV = (type, props) => ({ type, props });`, {});

  return {
    sandbox,
    ReactRefreshRuntime,
    evalDefine,
    load,
    apply,
    get performRefreshCount() {
      return performRefreshCount;
    },
    get fullRefreshReasons() {
      return fullRefreshReasons;
    },
  };
}

describe("Runtime: React Fast Refresh boundary engine (real react-refresh/runtime + Oxc)", () => {
  test("leaf component edit updates in-place via Fast Refresh without re-evaluating parent", () => {
    const entryId = "/app/index.tsx";
    const appId = "/app/App.tsx";
    const counterId = "/app/Counter.tsx";
    const env = createFastRefreshSandbox(entryId);

    let appEvalCount = 0;
    env.sandbox.__bumpApp = () => {
      appEvalCount++;
    };

    const counterV1 = compileUserModuleToCjs(counterId, `export function Counter() { return <div data-v="v1" />; }`);
    const appCode = compileUserModuleToCjs(
      appId,
      `import { Counter } from "./Counter";
      (globalThis as unknown as { __bumpApp(): void }).__bumpApp();
      export default function App() { return <Counter />; }`,
    );
    const entryCode = `const App = require("./App"); exports.App = App;`;

    env.evalDefine(counterId, counterV1, { "react/jsx-dev-runtime": "react/jsx-dev-runtime" });
    env.evalDefine(appId, appCode, {
      "./Counter": counterId,
      "react/jsx-dev-runtime": "react/jsx-dev-runtime",
    });
    env.evalDefine(entryId, entryCode, { "./App": appId });

    env.load(entryId);
    expect(appEvalCount).toBe(1);
    const firstCounter = env.load(counterId).Counter;
    expect(env.ReactRefreshRuntime.getFamilyByType(firstCounter)).toBeTruthy();

    const counterV2 = compileUserModuleToCjs(counterId, `export function Counter() { return <div data-v="v2" />; }`);
    const accepted = env.apply(
      [{ id: counterId, code: counterV2, deps: { "react/jsx-dev-runtime": "react/jsx-dev-runtime" } }],
      [counterId],
      { [counterId]: [appId], [appId]: [entryId] },
    );

    expect(accepted).toBe(true);
    expect(appEvalCount).toBe(1);
    expect(env.performRefreshCount).toBe(1);
    const secondCounter = env.load(counterId).Counter;
    expect(env.ReactRefreshRuntime.getFamilyByType(secondCounter)).toBe(
      env.ReactRefreshRuntime.getFamilyByType(firstCounter),
    );
  });

  test("non-component utility edit propagates up to importing React component boundary and Fast Refreshes", () => {
    const entryId = "/app/index.tsx";
    const appId = "/app/App.tsx";
    const utilId = "/app/label.ts";
    const env = createFastRefreshSandbox(entryId);

    env.evalDefine(utilId, `exports.LABEL = "HELLO_V1";`, {});
    const appCode = compileUserModuleToCjs(
      appId,
      `import { LABEL } from "./label";
      export function Greeting() { return <span>{LABEL}</span>; }`,
    );
    env.evalDefine(appId, appCode, {
      "./label": utilId,
      "react/jsx-dev-runtime": "react/jsx-dev-runtime",
    });
    env.evalDefine(entryId, `exports.Greeting = require("./App").Greeting;`, { "./App": appId });

    env.load(entryId);
    expect((env.load(appId).Greeting as () => { props: { children: string } })().props.children).toBe("HELLO_V1");

    const accepted = env.apply([{ id: utilId, code: `exports.LABEL = "HELLO_V2";`, deps: {} }], [utilId], {
      [utilId]: [appId],
      [appId]: [entryId],
    });
    expect(accepted).toBe(true);
    expect(env.performRefreshCount).toBe(1);
    expect((env.load(appId).Greeting as () => { props: { children: string } })().props.children).toBe("HELLO_V2");
  });

  test("invalidated boundary (adding non-component export) bails to full reload when parent is not a boundary", () => {
    const entryId = "/app/index.tsx";
    const appId = "/app/App.tsx";
    const env = createFastRefreshSandbox(entryId);

    const appV1 = compileUserModuleToCjs(appId, `export function Screen() { return <div />; }`);
    env.evalDefine(appId, appV1, { "react/jsx-dev-runtime": "react/jsx-dev-runtime" });
    env.evalDefine(entryId, `require("./App"); exports.booted = true;`, { "./App": appId });
    env.load(entryId);

    const appV2 = compileUserModuleToCjs(
      appId,
      `export const NOT_A_COMPONENT = 42; export function Screen() { return <div />; }`,
    );
    const accepted = env.apply(
      [{ id: appId, code: appV2, deps: { "react/jsx-dev-runtime": "react/jsx-dev-runtime" } }],
      [appId],
      { [appId]: [entryId] },
    );
    expect(accepted).toBe(false);
  });

  test("cyclic non-boundary modules bail cleanly instead of recursing forever", () => {
    const aId = "/app/a.ts";
    const bId = "/app/b.ts";
    const env = createFastRefreshSandbox(aId);
    env.evalDefine(aId, `exports.v = 1; require("./b");`, { "./b": bId });
    env.evalDefine(bId, `exports.v = 2; require("./a");`, { "./a": aId });
    env.load(aId);

    const accepted = env.apply([{ id: aId, code: `exports.v = 3; require("./b");`, deps: { "./b": bId } }], [aId], {
      [aId]: [bId],
      [bId]: [aId],
    });
    expect(accepted).toBe(false);
  });
});
