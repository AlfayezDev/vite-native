import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import type { NativeFrameworkAdapter, ViteNativeOptions } from "../../src/core/adapter.ts";
import { describeCompileError } from "../../src/core/dev-errors.ts";
import { startNativeDevServer } from "../../src/core/dev-server.ts";
import { slashed } from "../../src/core/files.ts";
import { buildNativeBundle } from "../../src/core/hermes.ts";
import { symlinkWorkspacePackages } from "../support/fixtures.ts";

let root: string;
const files: Record<string, string> = {
  "package.json": JSON.stringify({ name: "adapter-app", private: true }),
  "src/index.js": `import { name } from "./original"; import setting from "./main.custom"; globalThis.RESULT = [name, setting];`,
  "src/original.js": `export const name = "original";`,
  "src/replacement.js": `import { name as before } from "./original"; export const name = "instead of " + before;`,
  "src/main.custom": "",
  "src/configured.js": `import file from "@files/value"; globalThis.RESULT = [file, DEFINED];`,
  "src/value.js": `export default "from the file";`,
  "src/live.js": `const { run } = require("./a"); (globalThis.RUNS ??= []).push(run());
    import.meta.hot.accept(() => { globalThis.ACCEPTED = (globalThis.ACCEPTED ?? 0) + 1; });`,
  "src/a.js": `import { b } from "./b"; import table from "virtual:table"; export const name = "a"; export const run = () => [b(), table];`,
  "src/b.js": `import { name } from "./a"; import text from "./text.custom"; export const b = () => name + " with " + text;`,
  "src/text.custom": "one",
  "src/stubbed.js": `import leftOut from "left-out"; try { leftOut.open(); } catch (error) { globalThis.RESULT = error.message; }`,
  "src/refused.js": `import "./secret.server";`,
  "src/secret.server.js": `export {};`,
};

beforeAll(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "vn-adapter-")));
  mkdirSync(join(root, "src"));
  for (const [name, code] of Object.entries(files)) writeFileSync(join(root, name), code);
  symlinkWorkspacePackages(root, ["vite", "react-native"]);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const adapter = (setting: string, entry = "index"): NativeFrameworkAdapter => ({
  name: "adapter-test",
  cacheKey: setting,
  extensions: () => [".custom"],
  virtualEntry: () => `require("./src/${entry}.js");`,
  resolveFile(file, importer) {
    if (file.endsWith("secret.server.js")) throw new Error("this file is only for the server");
    const isOriginal = file.endsWith("original.js") && !importer?.endsWith("replacement.js");
    return isOriginal ? join(root, "src/replacement.js") : null;
  },
  transformPlugins: () => [
    {
      name: "custom",
      transform: (_code, id) =>
        id.endsWith(".custom") ? { code: `export default ${JSON.stringify(setting)};`, map: null } : null,
    },
  ],
});

const run = (code: string) => {
  const sandbox: Record<string, unknown> = { console };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);
  return JSON.stringify(sandbox.RESULT);
};
const release = async (use: NativeFrameworkAdapter, loadViteConfig: ViteNativeOptions["loadViteConfig"] = false) => {
  const options = { root, platform: "android", bytecode: false, loadViteConfig, adapter: use } as const;
  return readFileSync((await buildNativeBundle(options)).bundlePath, "utf8");
};
const development = async (
  use: NativeFrameworkAdapter,
  loadViteConfig: ViteNativeOptions["loadViteConfig"] = false,
) => {
  const options = { root, port: 0, host: "127.0.0.1", devMiddleware: false, loadViteConfig, adapter: use };
  const server = await startNativeDevServer({ ...options, platforms: ["android"] });
  try {
    return await (await fetch(`${server.url}/index.bundle?platform=android&dev=true`)).text();
  } finally {
    await server.close();
  }
};

for (const [mode, bundle] of Object.entries({ release, development })) {
  test(`${mode}: an adapter uses another file, which can still import the original`, async () => {
    expect(run(await bundle(adapter("one")))).toBe(JSON.stringify(["instead of original", "one"]));
  });

  test(`${mode}: files are compiled again after a setting of the adapter changed`, async () => {
    expect(run(await bundle(adapter("two")))).toBe(JSON.stringify(["instead of original", "two"]));
  });

  test(`${mode}: an adapter says why a package was left out`, async () => {
    const custom = { ...adapter("one", "stubbed"), stubMessage: (name: string) => `${name} is not in this variant` };
    expect(run(await bundle(custom, { stubbedPackages: ["left-out"] }))).toBe(`"left-out is not in this variant"`);
  });

  test(`${mode}: an adapter refuses a file`, async () => {
    const outcome = await bundle(adapter("one", "refused")).catch(String);
    expect(outcome).toContain("this file is only for the server");
  });

  test(`${mode}: an error of a plugin says which file it is about`, async () => {
    const transform = (_code: string, id: string) => {
      if (id.endsWith("value.js")) throw new Error("the plugin gave up");
      return null;
    };
    const plugins = [{ name: "failing", transform }];
    const config = { alias: { "@files": join(root, "src") }, define: {}, plugins };
    const outcome = await bundle(adapter("one", "configured"), config).catch(String);
    expect(outcome).toContain("the plugin gave up");
    expect(slashed(outcome)).toContain(slashed(join(root, "src/value.js")));
  });

  test(`${mode}: the Vite config can be given instead of loaded`, async () => {
    const config = {
      alias: { "@files": join(root, "src") },
      define: { DEFINED: '"defined"' },
      plugins: [
        {
          name: "app-plugin",
          transform: (code: string, id: string) =>
            id.endsWith("value.js") ? { code: code.replace("the file", "a plugin"), map: null } : null,
        },
      ],
    };
    const code = await bundle(adapter("one", "configured"), config);
    expect(run(code)).toBe(JSON.stringify(["from a plugin", "defined"]));
  });
}

test("a file change runs the modules above it again, also with a cycle, and leaves out virtual modules that stay the same", async () => {
  let table = "table";
  let tableLoads = 0;
  const custom: NativeFrameworkAdapter = {
    ...adapter("live", "live"),
    resolveId: (source) => (source === "virtual:table" ? "\0vite-native:table" : null),
    load(id) {
      if (id !== "\0vite-native:table") return null;
      tableLoads++;
      return { code: `export default ${JSON.stringify(table)};`, map: null };
    },
    onFileEvent: (_event, _file, _options, context) => context.invalidate("\0vite-native:table"),
    transformPlugins: () => [
      {
        name: "custom",
        transform(code, id) {
          if (!id.endsWith(".custom")) return null;
          if (code.includes("broken")) throw new Error("the text is broken");
          return { code: `export default ${JSON.stringify(code)};`, map: null };
        },
      },
    ],
  };
  const server = await startNativeDevServer({
    root,
    port: 0,
    host: "127.0.0.1",
    devMiddleware: false,
    loadViteConfig: false,
    adapter: custom,
    platforms: ["android"],
  });
  try {
    // The test reports the changes itself.
    await server.server.watcher.close();
    const bundler = server.bundlerFor("android");
    const sandbox: Record<string, unknown> = { console };
    sandbox.globalThis = sandbox;
    const context = vm.createContext(sandbox);
    vm.runInContext((await bundler.buildBundle()).code, context);

    const text = join(root, "src/text.custom");
    const save = async (content: string) => {
      writeFileSync(text, content);
      const patch = await bundler.handleFileEvent("change", text);
      const apply = sandbox.__vn_apply as (...args: unknown[]) => boolean;
      if (patch) expect(apply(patch.modules, patch.changedIds, patch.inverseDeps)).toBe(true);
      return patch?.changedIds.map((id) => id.replace(`${slashed(root)}/`, "")).sort();
    };

    expect(await save("two")).toEqual(["src/text.custom"]);
    expect(tableLoads).toBe(2);
    table = "new table";
    expect(await save("three")).toEqual(["\0vite-native:table", "src/text.custom"]);
    expect(JSON.stringify(sandbox.RUNS)).toBe(
      JSON.stringify([
        ["a with one", "table"],
        ["a with two", "table"],
        ["a with three", "new table"],
      ]),
    );
    expect(sandbox.ACCEPTED).toBe(2);

    expect(await save("broken").catch(String)).toContain("the text is broken");
    // The app still shows the error, so it needs an update even though everything is as it was.
    expect(await save("three")).toEqual(["\0vite-native:table", "src/text.custom"]);
  } finally {
    await server.close();
  }
});

test("a second save right after the first is not lost", async () => {
  const options = { root, port: 0, host: "127.0.0.1", devMiddleware: false, loadViteConfig: false } as const;
  const custom: NativeFrameworkAdapter = {
    name: "saves",
    virtualEntry: () => `require("./src/saved.js"); import.meta.hot.accept();`,
  };
  const saved = join(root, "src/saved.js");
  writeFileSync(saved, `globalThis.RESULT = "before";`);
  const server = await startNativeDevServer({ ...options, adapter: custom, platforms: ["android"] });
  try {
    await (await fetch(`${server.url}/index.bundle?platform=android&dev=true`)).text();
    const socket = new WebSocket(`ws://127.0.0.1:${server.port}/__vite_native_hmr?platform=android`);
    const formatted = new Promise<void>((done) => {
      socket.addEventListener("message", ({ data }) => {
        if (String(data).includes("saved")) writeFileSync(saved, `globalThis.RESULT = "formatted";`);
        if (String(data).includes("formatted")) done();
      });
    });
    await new Promise((done) => socket.addEventListener("open", done));
    writeFileSync(saved, `globalThis.RESULT = "saved";`);
    await formatted;
    socket.close();
  } finally {
    await server.close();
  }
}, 10_000);

test("a plugin's error with a place gets a code frame", () => {
  const file = join(root, "src/index.js");
  for (const message of ["bad import", `${file}:1:10 bad import`, `${file}:1:10: bad import\n> 1 | import`]) {
    const info = describeCompileError(Object.assign(new Error(message), { id: file, loc: { line: 1, column: 9 } }));
    expect(info.message.split("\n")[0]).toBe(`SyntaxError: ${file}: bad import (1:9)`);
    expect(info.message).toContain("> 1 | import");
    expect([info.filename, info.line, info.column]).toEqual([file, 1, 9]);
  }
});
