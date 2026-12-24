import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import type { NativeFrameworkAdapter, ViteNativeOptions } from "../../src/core/adapter.ts";
import { startNativeDevServer } from "../../src/core/dev-server.ts";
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
  "src/refused.js": `import "./secret.server";`,
  "src/secret.server.js": `export {};`,
};

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "vn-adapter-"));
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

  test(`${mode}: an adapter refuses a file`, async () => {
    const outcome = await bundle(adapter("one", "refused")).catch(String);
    expect(outcome).toContain("this file is only for the server");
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
