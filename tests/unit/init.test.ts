import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runDoctor } from "../../src/cli/doctor.ts";
import { runInit } from "../../src/cli/init.ts";
import { convertScripts, metroScripts } from "../../src/cli/scripts.ts";
import { webOnly } from "../../src/plugins/metro.ts";
import { symlinkWorkspacePackages } from "../support/fixtures.ts";

const convert = (script: string) => convertScripts({ script }).script;

describe("Unit: the scripts of package.json", () => {
  for (const [before, after] of [
    ["expo start", "vite-native dev"],
    ["expo start --dev-client", "vite-native dev"],
    ["npx expo start -c --port 8090", "npx vite-native dev --reset-cache --port 8090"],
    ["expo start --localhost", "vite-native dev --host localhost"],
    ["expo start --android", "vite-native android"],
    ["expo start -i -c", "vite-native ios --reset-cache"],
    ["expo run:android", "vite-native android"],
    ["bunx expo run:ios --configuration Release", "bunx vite-native ios --configuration Release"],
    ["cross-env APP_ENV=staging expo run:ios", "cross-env APP_ENV=staging vite-native ios"],
    ["EXPO_PUBLIC_API=x expo start", "EXPO_PUBLIC_API=x vite-native dev"],
    ["node env.js && expo start --go && echo done", "node env.js && vite-native dev && echo done"],
  ] as const) {
    test(`${before} becomes ${after}`, () => {
      expect(convert(before)).toBe(after);
    });
  }

  for (const script of [
    "expo start --web",
    "expo start --tunnel",
    "expo start --android --ios",
    "expo start --no-dev --minify",
    "expo start --port",
    "EXPO_UNSTABLE_ATLAS=true expo start",
    "expo export -p web",
    "expo export -p ios -p android",
    "expo prebuild",
    "expo startup",
    "echo expo start",
    "eas update",
  ]) {
    test(`${script} stays`, () => {
      expect(convert(script)).toBe(script);
    });
  }

  test("those that still bundle Android or iOS with Metro are found, those for web are not", () => {
    const scripts = {
      prod: "expo start --no-dev --minify",
      update: "rm -rf dist && bunx expo export -p ios -p android",
      both: "expo export --platform web --platform ios",
      web: "expo start --web",
      site: "expo export -p web",
      prebuild: "expo prebuild",
      start: "vite-native dev",
    };
    expect(metroScripts(scripts)).toEqual(["prod", "update", "both"]);
  });
});

describe("Unit: `webOnly` for metro.config.js", () => {
  const context = { resolveRequest: (_: unknown, name: string) => `metro:${name}` };
  const resolveWith = (config: unknown, platform: string) =>
    (config as { resolver: { resolveRequest: (...args: unknown[]) => unknown } }).resolver.resolveRequest(
      context,
      "react",
      platform,
    );

  test("web resolves as before, Android and iOS stop with the command to use", () => {
    const config = webOnly({ maxWorkers: 2, resolver: { sourceExts: ["js"], resolveRequest: () => "own" } });
    expect(config.maxWorkers).toBe(2);
    expect(config.resolver.sourceExts).toEqual(["js"]);
    expect(resolveWith(config, "web")).toBe("own");
    expect(resolveWith(webOnly({}), "web")).toBe("metro:react");
    for (const platform of ["android", "ios"]) {
      expect(() => resolveWith(config, platform)).toThrow(`bundles ${platform} with vite-native`);
    }
  });

  test("the config can be a function or a promise, as those that wrap other configs often are", async () => {
    const config = webOnly(async (base: { a: number }) => ({ ...base, resolver: {} }));
    const result = await config({ a: 1 });
    expect(result.a).toBe(1);
    expect(() => resolveWith(result, "ios")).toThrow("vite-native");
  });

  test("the extra bundle of EAS Build gets through", () => {
    process.argv.push("--eager");
    try {
      const config = { resolver: {} };
      expect(webOnly(config)).toBe(config);
    } finally {
      process.argv.pop();
    }
  });
});

describe("Unit: `vite-native init` and `doctor`", () => {
  let root: string;
  let lines: string[];
  const { log } = console;
  const write = (file: string, text: string) => writeFileSync(join(root, file), text);
  const read = (file: string) => readFileSync(join(root, file), "utf8");
  const output = () => lines.join("\n");

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "vn-init-"));
    lines = [];
    console.log = (line: string) => void lines.push(line);
  });
  afterEach(() => {
    console.log = log;
    rmSync(root, { recursive: true, force: true });
  });

  test("an Expo app gets new scripts, with the rest of package.json as it was, and a Metro config for web", () => {
    symlinkWorkspacePackages(root, ["expo"]);
    const before = `{\n\t"name": "app",\n\t"files": ["a", "b"],\n\t"scripts": {\n\t\t"start": "expo start",\n\t\t"update": "expo export"\n\t}\n}\n`;
    write("package.json", before);
    write(".gitignore", "node_modules/\n");
    expect(runInit(root)).toBe(0);
    expect(read(".gitignore")).toBe("node_modules/\n\n# vite-native\n.vite-native/\n");
    expect(read("package.json")).toBe(before.replace("expo start", "vite-native dev"));
    expect(read("metro.config.js")).toContain("webOnly(getDefaultConfig(__dirname))");
    expect(output()).toContain("still use Metro: update");

    const files = () => ["package.json", "metro.config.js", ".gitignore"].map(read);
    const once = files();
    runInit(root);
    expect(files()).toEqual(once);
    expect(output()).toContain("nothing to change");
  });

  test("a config that is there is extended, whatever it exports, or named when that is not possible", () => {
    symlinkWorkspacePackages(root, ["expo"]);
    write("package.json", "{}");
    write("metro.config.js", "module.exports = async () => ({ maxWorkers: 3 });\n");
    runInit(root);
    expect(read("metro.config.js").startsWith("module.exports = async () => ({ maxWorkers: 3 });\n")).toBe(true);
    expect(read("metro.config.js")).toEndWith(`metro").webOnly(module.exports);\n`);

    rmSync(join(root, "metro.config.js"));
    write("metro.config.mjs", "export default {};\n");
    runInit(root);
    expect(read("metro.config.mjs")).toBe("export default {};\n");
    expect(output()).toContain("in metro.config.mjs yourself");
  });

  test("an app without Expo gets `start` and `bundle` of vite-native, next to its own commands", () => {
    write("package.json", `{ "type": "module", "scripts": { "start": "react-native start" } }`);
    runInit(root);
    expect(read("react-native.config.cjs")).toContain("module.exports = { commands };");
    expect(read("package.json")).toContain("react-native start");

    rmSync(join(root, "react-native.config.cjs"));
    write("package.json", "{}");
    write("react-native.config.js", `module.exports = { commands: [{ name: "mine" }] };\n`);
    runInit(root);
    const patched = read("react-native.config.js").replace(
      `require("@alfayez-dev/vite-native/commands")`,
      `{ commands: [{ name: "start" }, { name: "bundle" }] }`,
    );
    write("react-native.config.js", patched);
    const { commands } = createRequire(import.meta.url)(join(root, "react-native.config.js"));
    expect(commands.map((command: { name: string }) => command.name)).toEqual(["mine", "start", "bundle"]);
  });

  test("`doctor` finds react-refresh where Bun and pnpm put it", () => {
    write("package.json", "{}");
    let dir = root;
    for (const name of ["expo", "babel-preset-expo", "react-refresh"]) {
      dir = join(dir, "node_modules", name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
    }
    writeFileSync(join(dir, "babel.js"), "");
    runDoctor(root);
    expect(output()).not.toContain("react-refresh");
  });
});
