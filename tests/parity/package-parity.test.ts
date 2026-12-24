import { expect, test } from "bun:test";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createBenchmarkFixture } from "../../benchmarks/fixtures.ts";
import { removeExpo, runInBoth } from "../support/metro.ts";

type Package = {
  json?: Record<string, unknown>;
  files: string[];
  paths?: string[];
  sources?: Record<string, string>;
  onlyExpo?: boolean;
};

const conditions = { import: "./import.mjs", require: "./require.cjs", default: "./default.js" };
const variants = ["import.mjs", "require.cjs", "default.js"];

/** Every file reports its own name, so the results show which one was picked. */
const packages: Record<string, Package> = {
  "main-module": { json: { main: "main.js", module: "module.mjs" }, files: ["main.js", "module.mjs"] },
  "browser-main": {
    json: { main: "main.js", module: "module.mjs", browser: "browser.js" },
    files: ["main.js", "module.mjs", "browser.js"],
  },
  "native-main": {
    json: { main: "main.js", browser: "browser.js", "react-native": "native.js" },
    files: ["main.js", "native.js", "browser.js"],
  },
  "main-without-extension": { json: { main: "./lib/main" }, files: ["lib/main.js"] },
  "main-directory": { json: { main: "lib" }, files: ["lib/index.js"] },
  "main-platform": { json: { main: "main.js" }, files: ["main.js", "main.android.js"] },
  "main-platform-without-extension": { json: { main: "main" }, files: ["main.js", "main.android.js"] },
  "no-main": { files: ["index.js", "index.android.js"] },
  conditions: { json: { exports: conditions }, files: variants },
  "conditions-nested": {
    json: { exports: { ".": { "react-native": conditions, default: "./other.js" } } },
    files: [...variants, "other.js"],
  },
  "condition-module": {
    json: { exports: { module: "./module.mjs", ...conditions } },
    files: ["module.mjs", ...variants],
  },
  "condition-browser": {
    json: { exports: { browser: "./browser.js", node: "./node.js", default: "./default.js" } },
    files: ["browser.js", "node.js", "default.js"],
  },
  "condition-mode": {
    json: { exports: { development: "./dev.js", production: "./prod.js", default: "./default.js" } },
    files: ["dev.js", "prod.js", "default.js"],
  },
  "only-import": { json: { main: "main.js", exports: { import: "./import.mjs" } }, files: ["main.js", "import.mjs"] },
  "only-require": {
    json: { main: "main.js", exports: { require: "./require.cjs" } },
    files: ["main.js", "require.cjs"],
  },
  "exports-platform": { json: { exports: "./index.js" }, files: ["index.js", "index.android.js"] },
  subpaths: {
    json: { exports: { ".": "./index.js", "./*": "./lib/*.js", "./deep/*.js": "./lib/deep-*.js", "./hidden/*": null } },
    files: ["index.js", "lib/a.js", "lib/deep-b.js", "hidden/c.js"],
    paths: ["a", "deep/b.js", "hidden/c", "lib/a"],
  },
  "subpaths-without-exports": {
    files: ["index.js", "a.js", "a.android.js", "b.native.js", "b.js", "c/index.js", "d.json", "f.ts", "f.js"],
    paths: ["a", "a.js", "b", "b.js", "c", "d", "f"],
    sources: { "d.json": `{ "file": "subpaths-without-exports/d.json" }` },
  },
  // React Native's config only finds these by their full name.
  "module-extensions": { files: ["index.js", "a.mjs", "a.cjs", "b.cjs"], paths: ["a", "b"], onlyExpo: true },
  "extension-order": {
    files: [
      "index.js",
      "a.ts",
      "a.android.js",
      "b.mjs",
      "b.android.cjs",
      "b.js",
      "c.jsx",
      "c.native.json",
      "d.native.js",
      "d.tsx",
    ],
    paths: ["a", "b", "c", "d"],
    sources: { "c.native.json": `{ "file": "extension-order/c.native.json" }` },
  },
  "browser-map": {
    json: {
      main: "main.js",
      browser: { "./server.js": "./client.js", "./main.js": "./main-browser.js", absent: false },
    },
    files: ["main.js", "main-browser.js", "client.js", "server.js", "uses.js"],
    paths: ["uses", "server.js"],
    sources: { "uses.js": `module.exports = { file: [require("./server").file, Object.keys(require("absent"))] };` },
  },
  "native-map": {
    json: { main: "main.js", browser: { "./a.js": "./b.js" }, "react-native": { "./a.js": "./c.js" } },
    files: ["main.js", "a.js", "b.js", "c.js"],
    paths: ["a.js"],
  },
  "native-map-main": {
    json: { main: "./lib/index.js", "react-native": { "./lib/index.js": "./lib/native.js" } },
    files: ["lib/index.js", "lib/native.js"],
  },
  "@scope/package": {
    json: { main: "dist", module: "module.mjs" },
    files: ["dist/index.js", "module.mjs", "a.js"],
    paths: ["a"],
  },
  "main-json": {
    json: { main: "data.json" },
    files: [],
    sources: { "data.json": `{ "file": "main-json/data.json" }` },
  },
  "nested-manifest": {
    files: ["index.js", "lib/sub.js", "lib/sub.mjs", "lib/sub-native.js"],
    paths: ["sub", "native"],
    sources: {
      "sub/package.json": `{ "main": "../lib/sub.js", "module": "../lib/sub.mjs" }`,
      "native/package.json": `{ "main": "../lib/sub.js", "react-native": "../lib/sub-native.js" }`,
    },
  },
  "nested-manifest-and-exports": {
    json: { exports: { ".": "./index.js", "./sub": conditions, "./lib/*": "./lib/*.js" } },
    files: ["index.js", ...variants, "lib/a.js", "lib/a.android.js", "sub/a.js", "sub/b.js"],
    paths: ["sub", "lib/a"],
    sources: {
      "sub/package.json": `{ "main": "a.js", "react-native": "b.js" }`,
      "lib/package.json": `{ "type": "commonjs" }`,
    },
  },
  "exports-and-map": {
    json: {
      exports: { ".": "./index.js", "./a": "./a.js" },
      browser: { "./index.js": "./browser.js", "./a.js": "./b.js" },
    },
    files: ["index.js", "browser.js", "a.js", "b.js"],
    paths: ["a", "a.js"],
  },
  "exports-array": { json: { exports: { ".": ["./a.js", "./b.js"] } }, files: ["a.js", "b.js"] },
  "exports-without-extension": {
    json: { main: "main.js", exports: { ".": "./missing.js", "./*": "./lib/*", "./x/*": "./lib/*.js" } },
    files: ["main.js", "lib/a.js", "x/a.js.js", "x/a.js"],
    paths: ["x/a.js", "a.js"],
  },
  // A CommonJS file and an ES module of a package, which load others.
  "loads-others": {
    files: [],
    paths: ["module.mjs"],
    sources: {
      "index.js": `module.exports = { file: [require("conditions").file, require("main-module").file, require("native-map-main").file] };`,
      "module.mjs": `import { file as a } from "conditions"; import { file as b } from "main-module"; export { file as c } from "condition-module"; export const file = [a, b];`,
    },
  },
  // Named like modules of Node.
  buffer: {
    json: { main: "main.js", browser: "browser.js" },
    files: ["main.js", "browser.js", "sub.js"],
    paths: ["sub"],
  },
  events: { json: { exports: conditions }, files: variants },
  util: { json: { main: "main.js", browser: { "./main.js": "./browser.js" } }, files: ["main.js", "browser.js"] },
  "uses-extra": {
    files: [],
    sources: {
      "index.js": `module.exports = { file: ["path", "extra-file", "extra-package", "extra-package/a", "extra-exports", "extra-installed", "events"].map((id) => ({
        path: () => require("path"), "extra-file": () => require("extra-file"), "extra-package": () => require("extra-package"), "extra-package/a": () => require("extra-package/a"),
        "extra-exports": () => require("extra-exports"), "extra-installed": () => require("extra-installed"), events: () => require("events"),
      })[id]().file) };`,
      "node_modules/extra-installed/index.js": `exports.file = "uses-extra/installed";`,
      "node_modules/events/index.js": `exports.file = "uses-extra/events";`,
    },
  },
  "own-imports": {
    json: { imports: { "#dep": { "react-native": "./native.js", default: "./other.js" }, "#syntax": conditions } },
    files: ["index.js", "native.js", "other.js", ...variants],
    sources: { "index.js": `module.exports = { file: [require("#dep").file, require("#syntax").file] };` },
  },
  // Both kinds of module, each loading CommonJS files.
  interop: {
    files: ["index.js"],
    paths: ["typed.mjs", "script"],
    sources: {
      "index.js": `module.exports = { file: "interop" };`,
      "compiled.js": `Object.defineProperty(exports, "__esModule", { value: true }); exports.default = "default"; exports.named = "named";`,
      "plain.js": `module.exports = { named: "named" };`,
      "typed.mjs": `import compiled, { named } from "./compiled"; import * as all from "./compiled"; import plain, { named as other } from "./plain"; import * as rest from "./plain"; export const file = [compiled, named, Object.keys(all).sort(), plain, other, Object.keys(rest).sort()];`,
      "script.js": `import compiled, { named } from "./compiled"; import * as all from "./compiled"; import plain, { named as other } from "./plain"; import * as rest from "./plain"; export const file = [compiled, named, Object.keys(all).sort(), plain, other, Object.keys(rest).sort()];`,
    },
  },
  "interop-module": {
    json: { type: "module", main: "index.js" },
    files: ["index.js"],
    sources: {
      "index.js": `import compiled from "interop/compiled"; import plain from "interop/plain"; import * as both from "conditions"; export const file = [compiled, plain, both.file];`,
    },
  },
};

function writePackages(root: string, isExpo: boolean): void {
  const included = Object.entries(packages).filter(([, { onlyExpo }]) => isExpo || !onlyExpo);
  const write = (file: string, text: string) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  const imports: string[] = [];
  const records: string[] = [];
  for (const [name, { json, files, paths = [], sources = {} }] of included) {
    const dir = join(root, "node_modules", name);
    write(join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0", ...json }));
    for (const file of files) {
      const value = JSON.stringify(`${name}/${file}`);
      write(join(dir, file), /\.mjs$/.test(file) ? `export const file = ${value};` : `exports.file = ${value};`);
    }
    for (const [file, text] of Object.entries(sources)) write(join(dir, file), text);
    for (const id of [name, ...paths.map((path) => `${name}/${path}`)]) {
      const local = `m${imports.length}`;
      imports.push(`import * as ${local} from ${JSON.stringify(id)};`);
      records.push(`record(${JSON.stringify(`import ${id}`)}, () => ${local});`);
      records.push(`record(${JSON.stringify(`require ${id}`)}, () => required[${JSON.stringify(id)}]());`);
      records.push(`lazy(${JSON.stringify(`import() ${id}`)}, () => import(${JSON.stringify(id)}));`);
    }
  }
  const ids = included.flatMap(([name, { paths = [] }]) => [name, ...paths.map((path) => `${name}/${path}`)]);
  write(
    join(root, "required.js"),
    ids.map((id) => `exports[${JSON.stringify(id)}] = () => require(${JSON.stringify(id)});`).join("\n"),
  );
  write(
    join(root, "packages.js"),
    `${imports.join("\n")}
const required = require("./required");
export const results = {};
const pending = [];
const record = (name, run) => { try { results[name] = run().file; } catch (error) { results[name] = "throws"; } };
const lazy = (name, run) => pending.push(run().then((module) => { results[name] = module.file; }, () => { results[name] = "throws"; }));
${records.join("\n")}
export const done = Promise.all(pending);
`,
  );
}

for (const app of ["Expo", "React Native"])
  test(`imports and requires get the files that Metro picks for ${app}`, async () => {
    const { root } = createBenchmarkFixture("starter");
    try {
      if (app !== "Expo") removeExpo(root);
      renameSync(join(root, "metro.config.js"), join(root, "metro.base.js"));
      writePackages(root, app === "Expo");
      const installed = (path: string) => join(root, "node_modules", path);
      const extraNodeModules = {
        path: installed("main-directory"),
        "extra-file": installed("subpaths/lib/a.js"),
        "extra-package": installed("subpaths-without-exports"),
        "extra-exports": installed("conditions"),
        "extra-installed": installed("conditions"),
        events: installed("conditions"),
      };
      const writeConfig = (settings: Record<string, unknown>) =>
        writeFileSync(
          join(root, "metro.config.js"),
          `const config = require("./metro.base");
module.exports = { ...config, resolver: { ...config.resolver, ...${JSON.stringify(settings)} } };`,
        );
      writeConfig({ extraNodeModules });
      for (const dev of [false, true]) {
        const { metro, ours } = await runInBoth(root, "./packages", dev, { resolve: { extraNodeModules } });
        expect({ dev, ...ours }).toEqual({ dev, ...metro });
      }

      // The same settings in both configs.
      writeConfig({
        extraNodeModules,
        unstable_conditionNames: ["browser", "require", "react-native"],
        resolverMainFields: ["browser", "main"],
        unstable_resolveExportsFromPackageRoot: false,
        unstable_applyBrowserSpecAfterExports: false,
      });
      const resolve = {
        extraNodeModules,
        conditions: ["browser", "require"],
        mainFields: ["browser", "main"],
        exportsFromPackageRoot: false,
      };
      for (const dev of [false, true]) {
        const { metro, ours } = await runInBoth(root, "./packages", dev, { resolve });
        expect(metro["import conditions"]).toBe("conditions/import.mjs");
        expect(metro["import native-main"]).toBe("native-main/browser.js");
        expect({ dev, ...ours }).toEqual({ dev, ...metro });
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);
