import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import vm from "node:vm";
import { AnyMap } from "@jridgewell/trace-mapping";
import { createServer } from "vite";
import { createBenchmarkFixture } from "../../benchmarks/fixtures.ts";
import { exportNativeUpdate } from "../../src/cli/export.ts";
import { slashed } from "../../src/core/files.ts";
import { buildNativeBundle } from "../../src/core/hermes.ts";
import { viteNative } from "../../src/plugins/vite.ts";
import { foldPlatformSelect } from "../../src/react-native/babel-compat.ts";
import { parseHmrServerMessage } from "../../src/types/protocol.ts";
import { HERMES_MAGIC, onWindows, PNG_2X2, repoRoot, symlinkWorkspacePackages } from "../support/fixtures.ts";

function walkRelFiles(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const abs = join(dir, entry);
    if (statSync(abs).isDirectory()) out.push(...walkRelFiles(abs, base));
    else out.push(relative(base, abs).replaceAll("\\", "/"));
  }
  return out.sort();
}

function readTree(dir: string): Record<string, string> {
  return Object.fromEntries(
    walkRelFiles(dir).map((rel) => [
      rel,
      createHash("md5")
        .update(readFileSync(join(dir, rel)))
        .digest("hex"),
    ]),
  );
}

/** The records passed to `AssetRegistry.registerAsset` in a bundle, which `expo-asset` and `expo-updates` read at runtime. */
function readAssetRecords(bundlePath: string): Record<string, unknown> {
  const records: Record<string, unknown> = {};
  for (const [literal] of readFileSync(bundlePath, "utf8").matchAll(/\{[^{}]*httpServerLocation[^{}]*\}/g)) {
    try {
      const record = vm.runInNewContext(`(${literal})`) as { httpServerLocation: string; name?: string; type?: string };
      if (record.name) records[`${record.httpServerLocation}/${record.name}.${record.type}`] = { ...record };
    } catch {
      /* not an asset record */
    }
  }
  return JSON.parse(JSON.stringify(records)) as Record<string, unknown>;
}

/** `both` has a plain and an `@1x` file, `mixed` a platform file beside plain ones. */
function writeTrickyAssets(root: string): string {
  const files = ["both.png", "both@1x.png", "both@2x.png", "mixed@2x.ios.png", "mixed@2x.android.png", "mixed@3x.png"];
  for (const file of files) writeFileSync(join(root, "assets", file), Buffer.concat([PNG_2X2, Buffer.from(file)]));
  // `expo-router` requires `.xml` vector drawables.
  writeFileSync(
    join(root, "assets/arrow.xml"),
    `<vector xmlns:android="http://schemas.android.com/apk/res/android" />`,
  );
  writeFileSync(join(root, "assets/logo.svg"), `<svg viewBox="0 0 40 20"></svg>`);
  writeFileSync(join(root, "assets/chime.caf"), "CAF");
  const names = ["both.png", "mixed.png", "arrow.xml", "logo.svg", "chime.caf"];
  return `\nexport const tricky = [${names.map((name) => `require("./assets/${name}")`).join(", ")}];\n`;
}

describe("Parity with Metro", () => {
  test.skipIf(onWindows)(
    "Android assets and `keep.xml` are the same as Metro's",
    async () => {
      const fx = createBenchmarkFixture("starter");
      try {
        writeFileSync(join(fx.root, "assets/custom.ttf"), Buffer.from("FAKE_TTF_DATA"));
        writeFileSync(join(fx.root, "assets/badge.png"), PNG_2X2);
        writeFileSync(join(fx.root, "assets/badge@2x.png"), PNG_2X2);
        writeFileSync(join(fx.root, "assets/badge@3x.png"), PNG_2X2);
        writeFileSync(
          join(fx.root, "App.tsx"),
          `${readFileSync(join(fx.root, "App.tsx"), "utf8")}
export const extraAssets = [require("./assets/custom.ttf"), require("./assets/badge.png")];
${writeTrickyAssets(fx.root)}`,
        );

        const expoBin = createRequire(join(repoRoot, "package.json")).resolve("expo/bin/cli");
        const metroAssets = join(fx.root, "out-metro-android-assets");
        const metroRes = spawnSync(
          "node",
          [
            expoBin,
            "export:embed",
            "--platform",
            "android",
            "--dev",
            "false",
            "--minify",
            "false",
            "--entry-file",
            "index.js",
            "--bundle-output",
            join(fx.root, "metro-android.js"),
            "--assets-dest",
            metroAssets,
          ],
          { cwd: fx.root, encoding: "utf8" },
        );
        if (metroRes.status !== 0) {
          throw new Error(`Metro export:embed failed:\n${metroRes.stderr || metroRes.stdout}`);
        }

        const vnAssets = join(fx.root, "out-vn-android-assets");
        const built = await buildNativeBundle({
          root: fx.root,
          platform: "android",
          dev: false,
          minify: false,
          bytecode: false,
          loadViteConfig: false,
          assetsDest: vnAssets,
          outDir: join(fx.root, "out-vn-android"),
        });

        const metroFiles = walkRelFiles(metroAssets);
        const vnFiles = walkRelFiles(vnAssets);
        expect(vnFiles).toEqual(metroFiles);
        expect(vnFiles).toContain("raw/keep.xml");
        expect(vnFiles.some((f) => f.endsWith(".ttf") && f.startsWith("raw/"))).toBe(true);

        const { "raw/keep.xml": _metroKeep, ...metroTree } = readTree(metroAssets);
        const { "raw/keep.xml": _vnKeep, ...vnTree } = readTree(vnAssets);
        expect(vnTree).toEqual(metroTree);
        expect(readAssetRecords(built.bundlePath)).toEqual(readAssetRecords(join(fx.root, "metro-android.js")));

        const parseKeepSet = (xml: string): string[] => {
          const match = /tools:keep="([^"]*)"/.exec(xml);
          return (match?.[1] ?? "").split(",").filter(Boolean).sort();
        };
        expect(parseKeepSet(readFileSync(join(vnAssets, "raw/keep.xml"), "utf8"))).toEqual(
          parseKeepSet(readFileSync(join(metroAssets, "raw/keep.xml"), "utf8")),
        );
      } finally {
        fx.cleanup();
      }
    },
    120_000,
  );

  test.skipIf(onWindows)(
    "iOS assets and the asset catalog are the same as Metro's",
    async () => {
      const fx = createBenchmarkFixture("starter");
      try {
        writeFileSync(join(fx.root, "assets/custom.ttf"), Buffer.from("FAKE_TTF_DATA"));
        writeFileSync(
          join(fx.root, "App.tsx"),
          `${readFileSync(join(fx.root, "App.tsx"), "utf8")}
export const fontAsset = require("./assets/custom.ttf");
${writeTrickyAssets(fx.root)}`,
        );

        const expoBin = createRequire(join(repoRoot, "package.json")).resolve("expo/bin/cli");
        const metroAssets = join(fx.root, "out-metro-ios-assets");
        const metroCatalogRoot = join(fx.root, "out-metro-ios-catalog");
        mkdirSync(join(metroCatalogRoot, "RNAssets.xcassets"), { recursive: true });

        const metroRes = spawnSync(
          "node",
          [
            expoBin,
            "export:embed",
            "--platform",
            "ios",
            "--dev",
            "false",
            "--minify",
            "false",
            "--entry-file",
            "index.js",
            "--bundle-output",
            join(fx.root, "metro-ios.js"),
            "--assets-dest",
            metroAssets,
            "--asset-catalog-dest",
            metroCatalogRoot,
          ],
          { cwd: fx.root, encoding: "utf8" },
        );
        if (metroRes.status !== 0) {
          throw new Error(`Metro iOS export:embed failed:\n${metroRes.stderr || metroRes.stdout}`);
        }

        const vnAssets = join(fx.root, "out-vn-ios-assets");
        const vnCatalogRoot = join(fx.root, "out-vn-ios-catalog");
        mkdirSync(join(vnCatalogRoot, "RNAssets.xcassets"), { recursive: true });

        const built = await buildNativeBundle({
          root: fx.root,
          platform: "ios",
          dev: false,
          minify: false,
          bytecode: false,
          loadViteConfig: false,
          assetsDest: vnAssets,
          assetCatalogDest: vnCatalogRoot,
          outDir: join(fx.root, "out-vn-ios"),
        });

        expect(readTree(vnAssets)).toEqual(readTree(metroAssets));
        expect(readAssetRecords(built.bundlePath)).toEqual(readAssetRecords(join(fx.root, "metro-ios.js")));
        expect(walkRelFiles(vnCatalogRoot)).toEqual(walkRelFiles(metroCatalogRoot));

        for (const rel of walkRelFiles(metroCatalogRoot).filter((f) => f.endsWith("Contents.json"))) {
          expect(JSON.parse(readFileSync(join(vnCatalogRoot, rel), "utf8"))).toEqual(
            JSON.parse(readFileSync(join(metroCatalogRoot, rel), "utf8")),
          );
        }
      } finally {
        fx.cleanup();
      }
    },
    120_000,
  );

  test("`Platform.select` is only replaced where it is React Native's", () => {
    const src = `import { Platform, Platform as RNPlatform } from "react-native";
export const realOs = Platform.OS;
export const realSelect = Platform.select({ ios: "IOS_VAL", android: "ANDROID_VAL", default: "DEF" });
export const aliasedSelect = RNPlatform.select({ ios: "ALIAS_IOS", android: "ALIAS_ANDROID" });
export function shadowedParam(Platform) {
  return { os: Platform.OS, picked: Platform.select({ web: "WEB_SHADOWED", android: "WRONG" }) };
}
export function shadowedBlock() {
  const Platform = { OS: "custom", select: (m) => m.custom };
  return { os: Platform.OS, picked: Platform.select({ custom: "CUSTOM_OK", android: "WRONG" }) };
}
`;
    const out = foldPlatformSelect(src, "App.js", "android");
    expect(out).not.toBeNull();
    expect(out).toContain(`export const realOs = "android";`);
    expect(out).toContain(`"ANDROID_VAL"`);
    expect(out).not.toContain(`"IOS_VAL"`);
    expect(out).toContain(`RNPlatform.select({ ios: "ALIAS_IOS", android: "ALIAS_ANDROID" })`);

    const runnable = `const RNPlatform = { select: (arms) => arms.android };
${out!
  .replace(/^import .*$/m, "")
  .replaceAll("export const ", "const ")
  .replaceAll("export function ", "function ")}
globalThis.__OUT = {
  realOs,
  realSelect,
  aliasedSelect,
  param: shadowedParam({ OS: "web", select: (m) => m.web }),
  block: shadowedBlock(),
};`;
    const sandbox: Record<string, unknown> = {};
    sandbox.globalThis = sandbox;
    vm.runInNewContext(runnable, sandbox);
    expect(sandbox.__OUT).toEqual({
      realOs: "android",
      realSelect: "ANDROID_VAL",
      aliasedSelect: "ALIAS_ANDROID",
      param: { os: "web", picked: "WEB_SHADOWED" },
      block: { os: "custom", picked: "CUSTOM_OK" },
    });
  });

  test.skipIf(onWindows)(
    "debug IDs match in the bundle and its source map, and `export` writes the files of an update",
    async () => {
      const fx = createBenchmarkFixture("starter");
      try {
        const built = await buildNativeBundle({
          root: fx.root,
          platform: "android",
          dev: false,
          bytecode: true,
          keepJs: true,
          debugId: true,
          loadViteConfig: false,
          outDir: join(fx.root, "out-debug-id"),
        });

        expect(built.debugId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        const jsText = readFileSync(`${built.bundlePath}.js`, "utf8");
        expect(jsText).toContain("_sentryDebugIds");
        expect(jsText).toContain(`//# debugId=${built.debugId}`);

        const hbcMap = JSON.parse(readFileSync(built.sourcemapPath, "utf8")) as {
          debugId?: string;
          sources?: string[];
        };
        expect(hbcMap.debugId).toBe(built.debugId);
        expect(hbcMap.sources?.some((s) => s.includes("App.tsx"))).toBe(true);
        expect(new AnyMap(hbcMap as Parameters<typeof AnyMap>[0])).toBeDefined();

        writeFileSync(join(fx.root, "assets/unique.ttf"), Buffer.from("UNIQUE_OTA_FONT"));
        writeFileSync(
          join(fx.root, "App.tsx"),
          `${readFileSync(join(fx.root, "App.tsx"), "utf8")}
export const otaFont = require("./assets/unique.ttf");
export const otaHuge = require("./assets/huge.png");
${writeTrickyAssets(fx.root)}`,
        );
        for (const file of ["huge.png", "huge@4x.png"]) {
          writeFileSync(join(fx.root, "assets", file), Buffer.concat([PNG_2X2, Buffer.from(file)]));
        }
        const exported = await exportNativeUpdate({
          root: fx.root,
          platforms: ["android", "ios"],
          outputDir: join(fx.root, "ota-dist"),
          embeddedManifestDir: join(fx.root, "ota-embedded"),
        });
        expect(exported.metadata.version).toBe(0);
        expect(exported.metadata.bundler).toBe("metro");
        for (const plat of ["android", "ios"] as const) {
          const meta = exported.metadata.fileMetadata[plat];
          expect(meta?.bundle).toMatch(new RegExp(`^_expo/static/js/${plat}/index-[0-9a-f]{32}\\.hbc$`));
          const hbcPath = join(exported.outputDir, meta!.bundle);
          expect(readFileSync(hbcPath).subarray(0, 8).equals(HERMES_MAGIC)).toBe(true);
          expect(meta!.assets.length).toBeGreaterThanOrEqual(2);
          for (const a of meta!.assets) {
            expect(existsSync(join(exported.outputDir, a.path))).toBe(true);
          }
          const embeddedPath = exported.embeddedManifestPaths[plat]!;
          const embedded = JSON.parse(readFileSync(embeddedPath, "utf8")) as {
            id: string;
            commitTime: number;
            assets: Array<{ packagerHash: string }>;
          };
          expect(embedded.assets.length).toBeGreaterThanOrEqual(2);
          expect(embedded.assets[0]?.packagerHash).toMatch(/^[0-9a-f]{32}$/);
        }

        const expoBin = createRequire(join(repoRoot, "package.json")).resolve("expo/bin/cli");
        const platformArgs = ["--platform", "android", "--platform", "ios"];
        const expoExport = spawnSync(
          "node",
          [expoBin, "export", ...platformArgs, "--output-dir", "expo-dist", "--dump-assetmap"],
          { cwd: fx.root, encoding: "utf8", env: { ...process.env, CI: "1", EXPO_NO_TELEMETRY: "1" } },
        );
        if (expoExport.status !== 0) throw new Error(expoExport.stderr || expoExport.stdout);
        const readExport = (dir: string) => {
          const { fileMetadata } = JSON.parse(
            readFileSync(join(dir, "metadata.json"), "utf8"),
          ) as typeof exported.metadata;
          const list = (plat: "android" | "ios") => fileMetadata[plat]!.assets.map((a) => `${a.path}.${a.ext}`).sort();
          const assetMap = JSON.parse(readFileSync(join(dir, "assetmap.json"), "utf8")) as Record<
            string,
            { files: string[]; fileHashes: string[] }
          >;
          // Some fixture images are identical, and either name may stand for them, so count `files` only.
          const files = Object.entries(assetMap).map(([hash, a]) => [hash, a.files.length, a.fileHashes] as const);
          return { android: list("android"), ios: list("ios"), files: files.sort((a, b) => a[0].localeCompare(b[0])) };
        };
        expect(readExport(exported.outputDir)).toEqual(readExport(join(fx.root, "expo-dist")));
      } finally {
        fx.cleanup();
      }
    },
    120_000,
  );

  test.skipIf(onWindows)(
    "the expo-updates build step lists the same assets as Metro, without starting it",
    () => {
      const fx = createBenchmarkFixture("starter");
      try {
        const appPath = join(fx.root, "App.tsx");
        writeFileSync(appPath, `${readFileSync(appPath, "utf8")}\n${writeTrickyAssets(fx.root)}`);
        // The calls `expo-updates` makes in `createManifestForBuildAsync.js`.
        const script = `
        const cli = require("expo/internal/unstable-expo-updates-cli-exports");
        const root = process.cwd();
        const options = { platform: "ios", entryFile: "index.js", minify: false, dev: false, resetCache: false };
        (async () => {
          const { server, bundleRequest } = await cli.createMetroServerAndBundleRequestAsync(root, options);
          const assets = await cli.exportEmbedAssetsAsync(server, bundleRequest, root, options);
          server.end();
          const list = assets.map((a) => [a.httpServerLocation, a.name, a.type, a.scales, a.fileHashes]);
          const metro = Object.keys(require.cache).some((file) => file.includes("/metro/src/Server"));
          require("fs").writeFileSync(process.argv[1], JSON.stringify({ metro, list }));
          process.exit(0);
        })();`;
        const run = (name: string, nodeArgs: string[]) => {
          const out = join(fx.root, name);
          const res = spawnSync("node", [...nodeArgs, "-e", script, out], { cwd: fx.root, encoding: "utf8" });
          if (res.status !== 0) throw new Error(res.stderr || res.stdout);
          const { metro, list } = JSON.parse(readFileSync(out, "utf8")) as { metro: boolean; list: unknown[] };
          return { metro, list: list.map((entry) => JSON.stringify(entry)).sort() };
        };
        const expected = run("metro-assets.json", []);
        const actual = run("vn-assets.json", ["--require", join(repoRoot, "dist/node/expo-updates-hook.cjs")]);
        expect(expected.metro).toBe(true);
        expect(actual.metro).toBe(false);
        expect(actual.list).toEqual(expected.list);
      } finally {
        fx.cleanup();
      }
    },
    120_000,
  );

  test("web aliases and plugins in `vite.config` stay away from native code, and unused files stop updating the app", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vn-web-iso-"));
    try {
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "web-iso-app", private: true }));
      symlinkWorkspacePackages(dir, ["vite"]);
      mkdirSync(join(dir, "src"), { recursive: true });
      mkdirSync(join(dir, "node_modules/react-native"), { recursive: true });
      writeFileSync(
        join(dir, "node_modules/react-native/package.json"),
        JSON.stringify({ name: "react-native", main: "index.js" }),
      );
      writeFileSync(join(dir, "node_modules/react-native/index.js"), `module.exports = { FROM: "REAL_NATIVE_RN" };\n`);
      mkdirSync(join(dir, "node_modules/react-native-web"), { recursive: true });
      writeFileSync(
        join(dir, "node_modules/react-native-web/package.json"),
        JSON.stringify({ name: "react-native-web", main: "index.js" }),
      );
      writeFileSync(join(dir, "node_modules/react-native-web/index.js"), `module.exports = { FROM: "WEB_RN_LEAK" };\n`);

      writeFileSync(join(dir, "src/helper.ts"), `export const HELPER = "HELPER_V1";\n`);
      writeFileSync(join(dir, "src/logo.customsvg"), `<svg />`);
      writeFileSync(join(dir, "src/mark.svg"), `<svg id="1"/>`);
      writeFileSync(
        join(dir, "src/entry.tsx"),
        `import RN from "react-native";
import { HELPER } from "./helper";
import Logo from "./logo.customsvg";
import Mark from "@/mark.svg?react";
export const out = { RN, HELPER, Logo, Mark };
`,
      );

      let pluginContextResolveWorked = false;
      const server = await createServer({
        root: dir,
        configFile: false,
        logLevel: "silent",
        server: { port: 0, host: "127.0.0.1" },
        resolve: {
          alias: {
            "react-native": "react-native-web",
            "@": join(dir, "src"),
          },
        },
        plugins: [
          {
            name: "@vitejs/plugin-react",
            transform(code) {
              return `/* WEB_REACT_PREAMBLE_LEAK */\n${code}`;
            },
          },
          {
            name: "custom-svg-with-context",
            async transform(code, id) {
              if (!id.endsWith(".customsvg")) return null;
              const resolved = await this.resolve("./helper", join(dir, "src/entry.tsx"));
              if (resolved?.id.endsWith("helper.ts")) pluginContextResolveWorked = true;
              this.addWatchFile(id);
              return { code: `export default "SVG_OK:${code.trim()}";`, map: null };
            },
          },
          {
            // Loads by query, like `vite-plugin-svgr`.
            name: "svg-component",
            enforce: "pre",
            load: (id) =>
              id.endsWith(".svg?react")
                ? `export default ${JSON.stringify(readFileSync(id.slice(0, -6), "utf8"))};`
                : null,
          },
          viteNative({
            port: "shared",
            platforms: ["android"],
            devMiddleware: false,
            adapter: {
              name: "iso-test",
              virtualEntry: () => `require("./src/entry.tsx");\n`,
            },
          }),
        ],
      });

      try {
        await server.listen();
        const addr = server.httpServer?.address();
        const port = typeof addr === "object" && addr ? addr.port : 0;
        const bundle = await (await fetch(`http://127.0.0.1:${port}/index.bundle?platform=android&dev=true`)).text();
        expect(bundle).toContain("REAL_NATIVE_RN");
        expect(bundle).not.toContain("WEB_RN_LEAK");
        expect(bundle).not.toContain("WEB_REACT_PREAMBLE_LEAK");
        expect(bundle).toContain("SVG_OK:<svg />");
        expect(bundle).toContain(`'<svg id="1"/>'`);
        expect(pluginContextResolveWorked).toBe(true);

        // Once `entry.tsx` stops importing `helper.ts`, editing the helper must not touch the running app
        // (it would force a full reload), and importing it again must bring in the latest version.
        const ws = new WebSocket(`ws://127.0.0.1:${port}/__vite_native_hmr?platform=android`);
        const msgs: string[] = [];
        const waiters: Array<(s: string) => void> = [];
        ws.addEventListener("message", (ev) => {
          const text = String(ev.data);
          const w = waiters.shift();
          if (w) w(text);
          else msgs.push(text);
        });
        const nextMsg = () =>
          msgs.length > 0
            ? Promise.resolve(msgs.shift()!)
            : new Promise<string>((res) => {
                waiters.push(res);
              });
        await nextMsg(); // connected
        writeFileSync(join(dir, "src/mark.svg"), `<svg id="2"/>`);
        const editMark = parseHmrServerMessage(await nextMsg());
        expect(editMark?.type === "update" && editMark.modules[0]?.code).toContain(`'<svg id="2"/>'`);
        writeFileSync(
          join(dir, "src/entry.tsx"),
          `import RN from "react-native";\nimport Logo from "./logo.customsvg";\nexport const out = { RN, Logo };\n`,
        );
        const editEntry = JSON.parse(await nextMsg()) as { type: string };
        expect(editEntry.type).toBe("update");
        writeFileSync(join(dir, "src/helper.ts"), `export const HELPER = "HELPER_V2";\n`);
        await new Promise((r) => setTimeout(r, 300));
        expect(msgs).toEqual([]);
        writeFileSync(
          join(dir, "src/entry.tsx"),
          `import { HELPER } from "./helper";\nexport const out = { HELPER };\n`,
        );
        const reimport = parseHmrServerMessage(await nextMsg());
        expect(reimport?.type).toBe("update");
        if (reimport?.type === "update") {
          const src = slashed(realpathSync.native(join(dir, "src")));
          const helperId = `${src}/helper.ts`;
          expect(reimport.changedIds).toEqual([`${src}/entry.tsx`, helperId]);
          expect(reimport.modules.find((m) => m.id === helperId)?.code).toContain("HELPER_V2");
        }
        ws.close();
      } finally {
        await server.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
