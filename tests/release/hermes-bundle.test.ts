import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { deserialize, serialize } from "node:v8";
import vm from "node:vm";
import { AnyMap, originalPositionFor } from "@jridgewell/trace-mapping";
import { runBundleCli } from "../../src/cli/bundle.ts";
import { startNativeDevServer } from "../../src/core/dev-server.ts";
import { slashed } from "../../src/core/files.ts";
import { buildNativeBundle } from "../../src/core/hermes.ts";
import type { NativeBundleManifest } from "../../src/types/protocol.ts";
import { HERMES_MAGIC, PNG_2X2, symlinkWorkspacePackages } from "../support/fixtures.ts";

export function createReleaseFixture(): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vn-release-hermes-")));
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "rn-release-fixture", private: true, main: "expo/AppEntry.js" }),
  );
  symlinkWorkspacePackages(dir, ["react", "react-native", "@react-native", "expo", "react-refresh", "vite"]);
  mkdirSync(join(dir, "assets"), { recursive: true });
  writeFileSync(join(dir, "assets/hero@2x.png"), PNG_2X2);
  mkdirSync(join(dir, "app"), { recursive: true });
  writeFileSync(join(dir, "app/index.tsx"), `export default function Home() { return "HOME_RELEASE_ROUTE"; }\n`);
  writeFileSync(
    join(dir, "App.tsx"),
    `import { Platform, Text } from "react-native";
import hero from "./assets/hero.png";

class StaticInitCheck {
  static ready = false;
  static {
    StaticInitCheck.ready = true;
  }
}

const routes = require.context(process.env.EXPO_ROUTER_APP_ROOT, true, /^\\.\\/.*\\.tsx$/);
const platformLabel = Platform.select({ ios: "RELEASE_IOS_ONLY", android: "RELEASE_ANDROID_ONLY", default: "OTHER" });

export default function App() {
  const fns: Array<() => number> = [];
  for (let i = 0; i < 3; i++) fns.push(() => i);
  return { Text, hero, ready: StaticInitCheck.ready, platformLabel, routes: routes.keys(), sum: fns.map((f) => f()) };
}
`,
  );
  return dir;
}

describe("Release: bundles and Hermes bytecode", () => {
  test("an Expo app becomes bytecode with a source map, assets and a manifest", async () => {
    const root = createReleaseFixture();
    try {
      const res = await buildNativeBundle({
        root,
        platform: "android",
        dev: false,
        bytecode: true,
        keepJs: true,
        report: true,
      });

      expect(existsSync(res.bundlePath)).toBe(true);
      expect(existsSync(res.sourcemapPath)).toBe(true);
      expect(existsSync(res.manifestPath)).toBe(true);
      expect(Boolean(res.reportPath && existsSync(res.reportPath))).toBe(true);

      const hbcBytes = readFileSync(res.bundlePath);
      expect(hbcBytes.subarray(0, 8).equals(HERMES_MAGIC)).toBe(true);
      expect(res.hbcBytes).toBeGreaterThan(1000);
      expect(res.assetCount).toBeGreaterThanOrEqual(1);
      expect(existsSync(join(res.assetsDir, "drawable-xhdpi", "assets_hero.png"))).toBe(true);

      const manifest = JSON.parse(readFileSync(res.manifestPath, "utf8")) as NativeBundleManifest;
      expect(manifest.bundler).toBe("vite-native-rolldown");
      expect(manifest.platform).toBe("android");
      expect(manifest.bytecode).toBe(true);
      expect(manifest.bundleSha256.length).toBe(64);

      const jsText = readFileSync(`${res.bundlePath}.js`, "utf8");
      expect(jsText).toContain("RELEASE_ANDROID_ONLY");
      expect(jsText).not.toContain("RELEASE_IOS_ONLY");
      expect(jsText).toContain("HOME_RELEASE_ROUTE");

      const composedMap = JSON.parse(readFileSync(res.sourcemapPath, "utf8")) as { sources?: string[] };
      expect(composedMap.sources?.some((s) => s.includes("App.tsx"))).toBe(true);
      const trace = new AnyMap(composedMap as Parameters<typeof AnyMap>[0]);
      expect(originalPositionFor(trace, { line: 1, column: 0 })).toBeDefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);

  test("`bundle` takes the flags that Gradle and Xcode pass", async () => {
    const root = createReleaseFixture();
    try {
      const outBundle = join(root, "out/main.jsbundle");
      const outMap = join(root, "out/main.jsbundle.map");
      const outAssets = join(root, "out/ios-assets");
      const exitCode = await runBundleCli(root, [
        "--entry-file",
        ".expo/.virtual-metro-entry.js",
        "--platform",
        "ios",
        "--dev",
        "false",
        "--minify",
        "false",
        "--reset-cache",
        "--bundle-output",
        outBundle,
        "--sourcemap-output",
        outMap,
        "--assets-dest",
        outAssets,
        "--asset-catalog-dest",
        join(root, "out/xcassets"),
        "--config-cmd",
        "node cli.js config",
      ]);
      expect(exitCode).toBe(0);
      expect(existsSync(outBundle)).toBe(true);
      expect(existsSync(outMap)).toBe(true);
      const jsText = readFileSync(outBundle, "utf8");
      expect(jsText).toContain("RELEASE_IOS_ONLY");
      expect(jsText).not.toContain("RELEASE_ANDROID_ONLY");
      expect(existsSync(join(outAssets, "assets/assets/hero@2x.png"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);

  test("runs side-effect files behind a re-exporting index, and parses Flow in packages without `@flow`", async () => {
    const dir = createReleaseFixture();
    try {
      const writePackage = (name: string, pkg: object, files: Record<string, string>) => {
        const root = join(dir, "node_modules", name);
        mkdirSync(root, { recursive: true });
        writeFileSync(join(root, "package.json"), JSON.stringify({ name, main: "index.js", ...pkg }));
        for (const [file, code] of Object.entries(files)) writeFileSync(join(root, file), code);
      };
      // The layout of `expo-asset`, whose `Asset.fx.js` makes images work after an OTA update.
      writePackage(
        "fx-package",
        { sideEffects: ["*.fx.js"] },
        {
          "index.js": `import "./setup.fx";\nexport * from "./value";\n`,
          "setup.fx.js": `globalThis.__FX_RAN = "FX_SETUP_RAN";\n`,
          "value.js": `export const value = "FX_VALUE";\n`,
        },
      );
      // The layout of `react-native-modal-datetime-picker`: Flow types and JSX, no pragma.
      writePackage(
        "flow-package",
        {},
        {
          "index.js": `import React from "react";
export class Picker extends React.PureComponent {
  onPress = (event: Event, date: ?Date) => date;
  render() {
    return (
      <Picker
        transparent
        label="FLOW_JSX"
      />
    );
  }
}
`,
        },
      );
      writeFileSync(
        join(dir, "App.tsx"),
        `import { value } from "fx-package";\nimport { Picker } from "flow-package";\nexport default () => [value, Picker];\n`,
      );
      // Imports all the way down: a `require` of the app would run every module it reaches and hide the problem.
      const adapter = { name: "esm-entry", virtualEntry: () => `import App from "./App"; globalThis.__APP = App;\n` };
      const options = { root: dir, platform: "ios", dev: false, bytecode: false, minify: false } as const;
      const trusting = await buildNativeBundle({ ...options, adapter: { ...adapter, trustsSideEffects: true } });
      expect(readFileSync(trusting.bundlePath, "utf8")).toContain("FX_VALUE");
      expect(readFileSync(trusting.bundlePath, "utf8")).not.toContain("FX_SETUP_RAN");
      const res = await buildNativeBundle({ ...options, adapter });
      const js = readFileSync(res.bundlePath, "utf8");
      expect(js).toContain("FX_VALUE");
      expect(js).toContain("FX_SETUP_RAN");
      expect(js).toContain("FLOW_JSX");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);

  test("plugins from `vite.config` run in release builds and in `vite-native dev`, and a broken config is reported", async () => {
    const dir = createReleaseFixture();
    try {
      writeFileSync(join(dir, "mark.svg"), `<svg id="mark"/>`);
      writeFileSync(join(dir, "modal-shim.ts"), `export default "MODAL_SHIM";\n`);
      writeFileSync(
        join(dir, "App.tsx"),
        `import { Modal } from "react-native";\nimport Mark from "./mark.svg?react";\nimport Aliased from "@/mark.svg?react";\nexport const label: string = "BEFORE";\nexport default () => [Mark, Aliased, label, Modal];\n`,
      );
      writeFileSync(
        join(dir, "plugins.ts"),
        `import { readFileSync } from "node:fs";
let root = "";
export const svg = {
  name: "svg-component",
  enforce: "pre",
  configResolved(config) { root = config.root; },
  load(id) {
    if (id.endsWith(".svg?react")) return "export default " + JSON.stringify("SVG in " + root + readFileSync(id.slice(0, -6), "utf8"));
  },
};
// Runs after \`vite-native\` has removed the types, like any plugin without \`enforce\`.
export const normal = {
  name: "normal",
  transform(code, id) {
    if (id.endsWith("App.tsx")) return code.replace("BEFORE", /: string/.test(code) ? "TYPED" : "UNTYPED_" + this.environment.name);
  },
};
// Swaps a file inside React Native, like \`react-native-live-direction\`.
export const redirect = {
  name: "redirect",
  enforce: "pre",
  async resolveId(source, importer, options) {
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id.endsWith("react-native/Libraries/Modal/Modal.js") ? root + "/modal-shim.ts" : null;
  },
};
export const webOnly = { name: "web-only", applyToEnvironment: (env) => env.name === "client", transform: (code) => code + ";globalThis.WEB_LEAK = 1;" };
export const buildOnly = { name: "build-only", apply: "build", transform: (code, id) => (id.endsWith("App.tsx") ? code + ";globalThis.BUILD_ONLY = 1;" : null) };
export const output = { name: "output", generateBundle() { throw new Error("web output hook ran"); } };
`,
      );
      writeFileSync(
        join(dir, "vite.config.ts"),
        `import { buildOnly, normal, output, redirect, svg, webOnly } from "./plugins";\nexport default { resolve: { alias: { "@": import.meta.dirname } }, plugins: [normal, redirect, [Promise.resolve(svg)], webOnly, buildOnly, output] };\n`,
      );
      const build = () => buildNativeBundle({ root: dir, platform: "ios", dev: false, bytecode: false, minify: false });
      const release = readFileSync((await build()).bundlePath, "utf8");
      const countSvg = (code: string) => code.split(`SVG in ${slashed(dir)}<svg id=`).length - 1;
      expect(countSvg(release)).toBe(1);
      expect(release).toContain("UNTYPED_ios");
      expect(release).toContain("MODAL_SHIM");
      expect(release).toContain("BUILD_ONLY");
      expect(release).not.toContain("WEB_LEAK");

      // `localhost` must answer on 127.0.0.1, where Expo's CLI looks for a running server.
      const server = await startNativeDevServer({
        root: dir,
        port: 8397,
        host: "localhost",
        platforms: ["android"],
        devMiddleware: false,
      });
      try {
        const dev = await (await fetch(`${server.url}/index.bundle?platform=android&dev=true`)).text();
        expect(countSvg(dev)).toBe(1);
        expect(dev).toContain("UNTYPED_android");
        expect(dev).toContain("MODAL_SHIM");
        expect(dev).not.toContain("BUILD_ONLY");
        expect(dev).not.toContain("WEB_LEAK");
      } finally {
        await server.close();
      }

      writeFileSync(join(dir, "vite.config.ts"), `import "./missing";\nexport default {};\n`);
      const error = await build().then(
        () => null,
        (e: Error) => e.message,
      );
      expect(error).toMatch(/could not load the Vite config .*missing/s);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);

  test("an adapter bundles another framework than React", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vn-custom-adapter-"));
    try {
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "custom-adapter-app", private: true }));
      symlinkWorkspacePackages(dir, ["vite"]);
      writeFileSync(join(dir, "main.custom"), `MAGIC_CUSTOM_TOKEN`);

      const res = await buildNativeBundle({
        root: dir,
        platform: "android",
        dev: false,
        bytecode: false,
        treeShakeReactNativeImports: false,
        loadViteConfig: false,
        adapter: {
          name: "custom-test",
          extensions: () => [".custom"],
          virtualEntry: () => `import msg from "./main.custom"; globalThis.__CUSTOM = msg;\n`,
          transformPlugins: () => [
            {
              name: "custom-compiler",
              transform(code, id) {
                if (!id.endsWith(".custom")) return null;
                return { code: `export default ${JSON.stringify(`COMPILED:${code.trim()}`)};`, map: null };
              },
            },
          ],
        },
      });
      const js = readFileSync(res.bundlePath, "utf8");
      expect(js).toContain("COMPILED:MAGIC_CUSTOM_TOKEN");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("packages that look for `require` find it, as `moment/locale` does", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vn-release-umd-"));
    try {
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "umd-test", private: true }));
      symlinkWorkspacePackages(dir, ["vite"]);
      writeFileSync(
        join(dir, "moment-stub.js"),
        `const locales = {};
module.exports = {
  defineLocale(name, cfg) { locales[name] = cfg; return cfg; },
  locales,
};
`,
      );
      // Exact UMD pattern used by moment/locale/*.js
      writeFileSync(
        join(dir, "locale-ar.js"),
        `;(function (global, factory) {
  typeof exports === 'object' && typeof module !== 'undefined' && typeof require === 'function'
    ? factory(require('./moment-stub'))
    : typeof define === 'function' && define.amd
      ? define(['./moment-stub'], factory)
      : factory(global.moment);
})(this, function (moment) {
  'use strict';
  return moment.defineLocale('ar', { ok: true });
});
`,
      );
      writeFileSync(
        join(dir, "entry.js"),
        `import moment from "./moment-stub";
import "./locale-ar";
globalThis.__RESULT = {
  arOk: moment.locales.ar?.ok === true,
  nodeEnv: process.env.NODE_ENV,
  devFlag: __DEV__,
  leakedGlobalRequire: typeof globalThis.require,
};
`,
      );

      for (const minify of [false, true]) {
        const res = await buildNativeBundle({
          root: dir,
          platform: "android",
          dev: false,
          minify,
          bytecode: false,
          treeShakeReactNativeImports: false,
          loadViteConfig: false,
          adapter: {
            name: "umd-test",
            virtualEntry: () => `import "./entry.js";\n`,
          },
        });
        const js = readFileSync(res.bundlePath, "utf8");
        const sandbox: Record<string, unknown> = {};
        sandbox.globalThis = sandbox;
        vm.runInNewContext(js, sandbox);
        expect(sandbox.__RESULT).toEqual({
          arOk: true,
          nodeEnv: "production",
          devFlag: false,
          leakedGlobalRequire: "undefined",
        });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("source maps keep the original lines, and Babel plugins run as production", async () => {
    const dir = createReleaseFixture();
    const nodeEnv = process.env.NODE_ENV;
    try {
      writeFileSync(
        join(dir, "env-plugin.cjs"),
        `module.exports = ({ types: t }) => ({ visitor: { Identifier(path, state) {
  if (path.node.name === "BABEL_ENV_NAME") path.replaceWith(t.stringLiteral(state.file.opts.envName));
} } });`,
      );
      writeFileSync(
        join(dir, "App.tsx"),
        `import {
  Platform,
  Text,
  View,
} from "react-native";

const label = Platform.select({
  ios: "IOS",
  android: "ANDROID",
  default: "OTHER",
});

export default function App() {
  if (globalThis.broken) throw new Error("MARKED_LINE");
  return ["ENV", BABEL_ENV_NAME, label, Text, View];
}
`,
      );
      const line =
        readFileSync(join(dir, "App.tsx"), "utf8")
          .split("\n")
          .findIndex((l) => l.includes("MARKED_LINE")) + 1;
      Reflect.deleteProperty(process.env, "NODE_ENV");
      for (const plugins of [[], [join(dir, "env-plugin.cjs")]]) {
        const res = await buildNativeBundle({
          root: dir,
          platform: "android",
          dev: false,
          bytecode: false,
          babel: { plugins },
        });
        const js = readFileSync(res.bundlePath, "utf8").split("\n");
        const at = js.findIndex((l) => l.includes("MARKED_LINE"));
        const trace = new AnyMap(JSON.parse(readFileSync(res.sourcemapPath, "utf8")));
        const original = originalPositionFor(trace, { line: at + 1, column: js[at]!.indexOf("MARKED_LINE") });
        expect([original.source?.split("/").pop(), original.line]).toEqual(["App.tsx", line]);
        if (plugins.length > 0) expect(js.join("\n")).toMatch(/.ENV.,.production./);
      }
      expect(process.env.NODE_ENV).toBe("production");
    } finally {
      if (nodeEnv !== undefined) process.env.NODE_ENV = nodeEnv;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("leaves React Native's development client out of release builds", async () => {
    const dir = createReleaseFixture();
    try {
      writeFileSync(
        join(dir, "App.tsx"),
        `export default () => [require("react-native/Libraries/Utilities/HMRClient"), require("./node_modules/react-native/Libraries/Utilities/HMRClient")];\n`,
      );
      const res = await buildNativeBundle({ root: dir, platform: "android", dev: false, bytecode: false });
      const { sources } = JSON.parse(readFileSync(res.sourcemapPath, "utf8")) as { sources: string[] };
      const included = (name: string) => sources.some((source) => source.endsWith(name));
      expect(included("Utilities/HMRClientProdShim.js")).toBe(true);
      expect(included("Utilities/HMRClient.js")).toBe(false);
      expect(included("pretty-format/build/index.js")).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);

  test("a repeat build reuses what it learned about unchanged files, and only those", async () => {
    const dir = createReleaseFixture();
    try {
      const app = join(dir, "App.tsx");
      const write = (value: string) =>
        writeFileSync(
          app,
          `import { Platform } from "react-native";\nexport default () => Platform.select({ android: "${value}", ios: "IOS" });\n`,
        );
      const build = async (resetCache = false) => {
        const res = await buildNativeBundle({
          root: dir,
          platform: "android",
          dev: false,
          bytecode: false,
          resetCache,
        });
        return readFileSync(res.bundlePath, "utf8");
      };
      write("FIRST");
      const first = await build();
      expect(first).toContain("FIRST");
      expect(first).not.toContain('"IOS"');
      expect(await build()).toBe(first);

      const cacheFile = join(dir, ".vite-native/cache/analysis-android.v8");
      const mark = () => {
        const saved = deserialize(readFileSync(cacheFile)) as { results: Map<string, unknown> };
        const start = readFileSync(app, "utf8").indexOf("Platform.select");
        for (const edits of saved.results.values()) {
          if (!Array.isArray(edits) || edits.length !== 2 || edits[0].start !== start) continue;
          edits[1].text = ', "FROM_CACHE")';
        }
        writeFileSync(cacheFile, serialize(saved));
      };
      mark();
      expect(await build()).toContain("FROM_CACHE");
      expect(await build(true)).toBe(first);

      mark();
      write("SECOND");
      const second = await build();
      expect(second).toContain("SECOND");
      expect(second).not.toContain("FROM_CACHE");

      writeFileSync(cacheFile, "damaged");
      expect(await build()).toBe(second);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);

  test("files asking for the same import get their own answer when their location changes it", async () => {
    const dir = createReleaseFixture();
    try {
      const write = (file: string, code: string) => {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), code);
      };
      const pkg = (at: string, name: string, extra: object = {}) =>
        write(`${at}/package.json`, JSON.stringify({ name, main: "index.js", ...extra }));
      // Answers are only reused by files that ask later, so `late` files sit two imports further down.
      const late = (file: string, code: string) => {
        const name = file.replace("/", "-");
        write(`late-${name}.ts`, `export { default } from "./later-${name}";`);
        write(`later-${name}.ts`, `export { default } from "./${file}";`);
        write(`${file}.ts`, code);
      };
      const reexport = (from: string) => `export { default } from "${from}";`;
      // Two versions of a package.
      pkg("node_modules/dep", "dep");
      write("node_modules/dep/index.js", `export default "DEP_TOP";`);
      pkg("node_modules/user", "user");
      write("node_modules/user/index.js", reexport("./lib/deep/file"));
      write("node_modules/user/lib/deep/file.js", reexport("dep"));
      pkg("node_modules/user/node_modules/dep", "dep");
      write("node_modules/user/node_modules/dep/index.js", `export default "DEP_NESTED";`);
      // The same relative name in two folders, and a file next to a folder.
      write("a/value.ts", `export default "VALUE_A";`);
      write("a/use.ts", reexport("./value"));
      write("b/value.ts", `export default "VALUE_B";`);
      late("b/use", reexport("./value"));
      write("both.ts", `export default "BOTH_FILE";`);
      write("both/index.ts", `export default "BOTH_FOLDER";`);
      late("use-folder", reexport("./both/"));
      // A platform variant importing the shared file, which others get too when they name its extension.
      for (const name of ["first", "last"]) {
        write(`${name}.ts`, `export default "${name}_SHARED";`);
        write(`${name}.android.ts`, `import shared from "./${name}.ts";\nexport default "ANDROID+" + shared;`);
      }
      late("use-first", reexport("./first.ts"));
      write("use-last.ts", reexport("./last.ts"));
      late("variant", reexport("./last"));
      write(
        "App.tsx",
        `import dep from "dep";
import user from "user";
import a from "./a/use";
import b from "./late-b-use";
import file from "./both";
import folder from "./late-use-folder";
import first from "./first";
import useFirst from "./late-use-first";
import useLast from "./use-last";
import last from "./late-variant";
export default { dep, user, a, b, file, folder, first, useFirst, useLast, last };
`,
      );
      const run = async () => {
        const res = await buildNativeBundle({
          root: dir,
          platform: "android",
          dev: false,
          bytecode: false,
          alias: { renamed: "plugin-value" },
          adapter: { name: "plain", virtualEntry: () => `import App from "./App"; globalThis.__APP = App;\n` },
        });
        const context: Record<string, unknown> = { console };
        context.globalThis = context;
        vm.runInNewContext(readFileSync(res.bundlePath, "utf8"), context);
        return JSON.parse(JSON.stringify(context.__APP));
      };
      const expected = {
        dep: "DEP_TOP",
        user: "DEP_NESTED",
        a: "VALUE_A",
        b: "VALUE_B",
        file: "BOTH_FILE",
        folder: "BOTH_FOLDER",
        first: "ANDROID+first_SHARED",
        useFirst: "first_SHARED",
        useLast: "last_SHARED",
        last: "ANDROID+last_SHARED",
      };
      expect(await run()).toEqual(expected);

      // A plugin may answer by importer, wherever it runs.
      for (const enforce of ["pre", "post"]) {
        write(
          "vite.config.mjs",
          `export default { plugins: [{ name: "by-importer", enforce: "${enforce}", resolveId(source, importer) {
  if (source === "plugin-value") return "\\0" + importer.split(/[\\\\/]/).at(-2);
}, load(id) { if (/^\\0[ab]$/.test(id)) return "export default 'PLUGIN_" + id.slice(1) + "'"; } }] };\n`,
        );
        for (const name of ["plugin-value", "renamed"]) {
          for (const folder of ["a", "b"]) write(`${folder}/use.ts`, reexport(name));
          expect(await run()).toEqual({ ...expected, a: "PLUGIN_a", b: "PLUGIN_b" });
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
