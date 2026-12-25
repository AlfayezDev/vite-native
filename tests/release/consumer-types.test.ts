import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { repoRoot, symlinkWorkspacePackages } from "../support/fixtures.ts";
import { createReleaseFixture } from "./hermes-bundle.test.ts";

describe("Release: the published package", () => {
  test("every export has types that a strict project accepts, with `bundler` and `node16` resolution", () => {
    const consumerDir = mkdtempSync(join(tmpdir(), "vn-consumer-types-"));
    try {
      writeFileSync(
        join(consumerDir, "package.json"),
        JSON.stringify({ name: "consumer-typecheck", private: true, type: "module" }),
      );
      symlinkWorkspacePackages(consumerDir, ["vite", "@jridgewell", "@types"]);
      mkdirSync(join(consumerDir, "node_modules/@alfayez-dev"), { recursive: true });
      symlinkSync(repoRoot, join(consumerDir, "node_modules/@alfayez-dev/vite-native"));

      writeFileSync(
        join(consumerDir, "check.ts"),
        `import viteNativeDefault, {
  buildNativeBundle,
  compileToHermesBytecode,
  findHermesc,
  reactNativeAdapter,
  startNativeDevServer,
  viteNative,
  withViteNative,
  type ExpoUpdatesManifest,
  type HmrServerMessage,
  type NativeFrameworkAdapter,
  type ViteNativePluginOptions,
} from "@alfayez-dev/vite-native";
import { viteNative as viteSub } from "@alfayez-dev/vite-native/vite";
import withExpo, { applyGradleViteBundler, applyXcodeViteEnv } from "@alfayez-dev/vite-native/expo";
import { startNativeDevServer as startSrv } from "@alfayez-dev/vite-native/server";
import { webOnly } from "@alfayez-dev/vite-native/metro";
import { commands } from "@alfayez-dev/vite-native/commands";
import { buildNativeBundle as buildSub } from "@alfayez-dev/vite-native/bundler";
import type { NativePlatform } from "@alfayez-dev/vite-native/adapter";
import { parseHmrServerMessage, assertNativePlatform } from "@alfayez-dev/vite-native/protocol";

const platform: NativePlatform = assertNativePlatform("ios", "consumer");
const opts: ViteNativePluginOptions = { port: 8081, platforms: [platform], worklets: "auto" };
const plugin = viteNative(opts);
const plugin2 = viteNativeDefault(opts);
const plugin3 = viteSub(opts);
const adapter: NativeFrameworkAdapter = reactNativeAdapter();
const gradle = applyGradleViteBundler("react {}", true);
const xcode = applyXcodeViteEnv("", true);
const msg: HmrServerMessage | null = parseHmrServerMessage('{"type":"connected"}');
const manifestCheck = (m: ExpoUpdatesManifest) => m.launchAsset.url;
const metroWorkers: number = webOnly({ maxWorkers: 2 }).maxWorkers;
const commandNames: string[] = commands.map((command) => command.name);
const expoCfg = withViteNative({ name: "App", slug: "app" });
const expoCfg2 = withExpo({ name: "App", slug: "app" });

void [
  metroWorkers,
  commandNames,
  plugin,
  plugin2,
  plugin3,
  adapter,
  gradle,
  xcode,
  msg,
  manifestCheck,
  expoCfg,
  expoCfg2,
  buildNativeBundle,
  buildSub,
  compileToHermesBytecode,
  findHermesc,
  startNativeDevServer,
  startSrv,
];
`,
      );

      const tscBin = join(repoRoot, "node_modules", ".bin", "tsc");

      for (const mode of [
        { name: "bundler", module: "ESNext", moduleResolution: "Bundler" },
        { name: "node16", module: "Node16", moduleResolution: "Node16" },
      ]) {
        const tsconfigPath = join(consumerDir, `tsconfig.${mode.name}.json`);
        writeFileSync(
          tsconfigPath,
          JSON.stringify({
            compilerOptions: {
              target: "ES2023",
              module: mode.module,
              moduleResolution: mode.moduleResolution,
              strict: true,
              noUncheckedIndexedAccess: true,
              noEmit: true,
              skipLibCheck: true,
              types: ["node"],
            },
            include: ["check.ts"],
          }),
        );
        const res = spawnSync(tscBin, ["-p", tsconfigPath], { cwd: consumerDir, encoding: "utf8" });
        if (res.status !== 0) {
          throw new Error(`Consumer tsc (${mode.name}) failed:\n${res.stdout}\n${res.stderr}`);
        }
        expect(res.status).toBe(0);
      }
    } finally {
      rmSync(consumerDir, { recursive: true, force: true });
    }
  });

  test("everything in the package loads in Node", () => {
    const check = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
        import rootDefault, { viteNative as rootVite, withViteNative as rootExpo, reactNativeAdapter } from "./dist/node/index.js";
        import plugin, { viteNative } from "./dist/node/vite-plugin.js";
        import { startNativeDevServer } from "./dist/node/server.js";
        import { buildNativeBundle } from "./dist/node/bundler.js";
        import { parseHmrServerMessage } from "./dist/node/protocol.js";
        import expoPlugin from "./app.plugin.js";
        import rnConfig from "./react-native.config.js";
        import { createRequire } from "node:module";
        const req = createRequire(import.meta.url);
        const expoCjs = req("./dist/node/expo-plugin.cjs");
        if (typeof rootDefault !== "function" || typeof rootVite !== "function" || typeof rootExpo !== "function") throw new Error("root index");
        if (typeof reactNativeAdapter !== "function") throw new Error("adapter");
        if (typeof plugin !== "function" || typeof viteNative !== "function") throw new Error("vite-plugin export");
        if (typeof startNativeDevServer !== "function") throw new Error("server export");
        if (typeof buildNativeBundle !== "function") throw new Error("bundler export");
        if (parseHmrServerMessage('{"type":"reload"}')?.type !== "reload") throw new Error("protocol export");
        if (typeof expoPlugin !== "function") throw new Error("app.plugin.js default export");
        if (typeof expoCjs.withViteNative !== "function") throw new Error("expo-plugin.cjs export");
        if (!Array.isArray(rnConfig.commands) || rnConfig.commands.length !== 2) throw new Error("react-native.config.js");
        console.log("NODE_EXPORTS_OK");
        `,
      ],
      { cwd: repoRoot, encoding: "utf8" },
    );
    expect(check.status).toBe(0);
    expect(check.stdout).toContain("NODE_EXPORTS_OK");

    const cliHelp = spawnSync(process.execPath, ["./dist/node/cli.js", "--help"], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    expect(cliHelp.status).toBe(0);
    expect(cliHelp.stdout).toContain("vite-native <command>");
  });

  test("the Expo plugin, `init` and `doctor` set up an app", () => {
    const root = createReleaseFixture();
    try {
      writeFileSync(join(root, "app.json"), JSON.stringify({ expo: { name: "Demo", slug: "demo" } }));
      mkdirSync(join(root, "android/app"), { recursive: true });
      mkdirSync(join(root, "ios"), { recursive: true });
      writeFileSync(join(root, "android/app/build.gradle"), `android {}\nreact {\n    autolinkLibrariesWithApp()\n}\n`);

      const initRes = spawnSync(process.execPath, [resolve(repoRoot, "dist/node/cli.js"), "init"], {
        cwd: root,
        encoding: "utf8",
      });
      expect(initRes.status).toBe(0);
      expect(readFileSync(join(root, "app.json"), "utf8")).toContain(`"@alfayez-dev/vite-native"`);
      expect(readFileSync(join(root, "android/app/build.gradle"), "utf8")).toContain(`bundleCommand = "bundle"`);
      expect(readFileSync(join(root, "ios/.xcode.env.local"), "utf8")).toContain(`export BUNDLE_COMMAND="bundle"`);

      expect(initRes.stdout).not.toContain("yourself");
      writeFileSync(join(root, "app.config.ts"), "export default { name: 'Demo' };");
      writeFileSync(join(root, "app.json"), JSON.stringify({ expo: { name: "Demo", slug: "demo" } }));
      const withConfig = spawnSync(process.execPath, [resolve(repoRoot, "dist/node/cli.js"), "init"], {
        cwd: root,
        encoding: "utf8",
      });
      expect(withConfig.stdout).toContain('Add "@alfayez-dev/vite-native" to `plugins` in app.config.ts yourself');
      rmSync(join(root, "app.config.ts"));

      const appJson = readFileSync(join(root, "app.json"), "utf8");
      writeFileSync(join(root, "app.json"), '{ "expo": {}, }');
      const broken = spawnSync(process.execPath, [resolve(repoRoot, "dist/node/cli.js"), "init"], {
        cwd: root,
        encoding: "utf8",
      });
      expect(broken.status).toBe(1);
      expect(broken.stderr).toMatch(/^vite-native init: app\.json is not valid JSON\./);
      writeFileSync(join(root, "app.json"), appJson);

      const docRes = spawnSync(process.execPath, [resolve(repoRoot, "dist/node/cli.js"), "doctor"], {
        cwd: root,
        encoding: "utf8",
      });
      expect(docRes.status).toBe(0);
      expect(docRes.stdout).toContain("[ok]   vite:");
      expect(docRes.stdout).toContain("[ok]   react-native:");
      expect(docRes.stdout).toContain("[ok]   hermesc:");
      expect(docRes.stdout).toContain("[ok]   android/app/build.gradle: uses vite-native");
      expect(docRes.stdout).toContain("[ok]   ios/.xcode.env.local: uses vite-native");

      const pluginCheck = spawnSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `
          import withViteNative from "./app.plugin.js";
          const out = withViteNative({ name: "Demo", slug: "demo", _internal: { projectRoot: ${JSON.stringify(root)} } });
          if (!out.mods?.android?.appBuildGradle || !out.mods?.ios?.dangerous) {
            throw new Error("Expected android.appBuildGradle and ios.dangerous mods");
          }
          console.log("EXPO_PLUGIN_MODS_OK");
          `,
        ],
        { cwd: repoRoot, encoding: "utf8" },
      );
      expect(pluginCheck.status).toBe(0);
      expect(pluginCheck.stdout).toContain("EXPO_PLUGIN_MODS_OK");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
