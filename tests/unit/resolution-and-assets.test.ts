import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { launcherArgs } from "../../src/cli/launcher-args.ts";
import {
  androidResourceIdentifier,
  assetModuleSource,
  createAndroidKeepXml,
  createAssetExtensionSet,
  discoverAsset,
  isAssetPath,
  readImageDimensions,
  writeReleaseAssets,
} from "../../src/core/assets.ts";
import { platformExtensions, resolveWithPlatformExtensions } from "../../src/core/files.ts";
import { resolveNativeOptions } from "../../src/core/options.ts";
import { createNativeResolvePlugin } from "../../src/core/resolve.ts";
import { rewriteReactNativeImports } from "../../src/core/rn-imports.ts";
import { applyGradleViteBundler, applyXcodeViteEnv } from "../../src/plugins/expo.ts";
import { foldPlatformSelect } from "../../src/react-native/babel-compat.ts";
import {
  type ContextDescriptor,
  generateContextModuleSource,
  removeServerExports,
  transformExpoRouterAndRequireContext,
} from "../../src/react-native/expo-router.ts";
import { PNG_2X2, repoRoot } from "../support/fixtures.ts";

function callResolveId(
  plugin: ReturnType<typeof createNativeResolvePlugin>["plugin"],
  source: string,
  importer: string,
) {
  const hook = plugin.resolveId;
  const handler = (typeof hook === "function" ? hook : hook!.handler) as unknown as (
    this: { resolve(): Promise<null> },
    source: string,
    importer: string,
    options: unknown,
  ) => Promise<unknown>;
  return handler.call({ resolve: async () => null }, source, importer, {});
}

describe("Unit: Resolution, assets, expo-router & config patchers", () => {
  test("refuses React Native versions whose Hermes cannot run the output", () => {
    const dir = mkdtempSync(join(tmpdir(), "vn-rn-version-"));
    const resolveWith = (version: string) => {
      const root = mkdtempSync(join(dir, "app-"));
      mkdirSync(join(root, "node_modules/react-native"), { recursive: true });
      writeFileSync(join(root, "node_modules/react-native/package.json"), JSON.stringify({ version }));
      try {
        resolveNativeOptions({ root, platform: "android" });
        return "accepted";
      } catch (error) {
        return (error as Error).message;
      }
    };
    try {
      expect(resolveWith("0.83.10")).toContain("found React Native 0.83.10, 0.84+ is required");
      for (const version of ["0.84.0", "0.89.1", "0.90.0-rc.0", "0.0.0-20261224-nightly", "1.0.0"]) {
        expect(resolveWith(version)).toBe("accepted");
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("each extension is tried for the platform, then `.native`, then all platforms, before the next one", () => {
    const dir = mkdtempSync(join(tmpdir(), "vn-resolve-"));
    try {
      for (const file of ["Btn.tsx", "Btn.native.tsx", "Btn.ios.tsx", "Btn.ios.js", "Btn.android.js"]) {
        writeFileSync(join(dir, file), "");
      }
      const pick = (platform: "ios" | "android", sourceExtensions: string[]) => {
        const extensions = platformExtensions({
          platform,
          sourceExtensions,
          adapter: { name: "test", virtualEntry: () => "" },
        });
        return basename(resolveWithPlatformExtensions(join(dir, "Btn"), extensions) ?? "");
      };
      expect(pick("ios", [".ts", ".tsx", ".js"])).toBe("Btn.ios.tsx");
      expect(pick("android", [".ts", ".tsx", ".js"])).toBe("Btn.native.tsx");
      expect(pick("android", [".js", ".ts", ".tsx"])).toBe("Btn.android.js");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("`vite-native ios|android` passes on only the flags that Expo and React Native accept", () => {
    const own = ["--host", "localhost", "--entry-file=index.ts", "--reset-cache"];
    expect(launcherArgs([...own, "--device", "X"], true)).toEqual(["--device", "X", "--no-bundler"]);
    expect(launcherArgs([...own, "--port", "8190"], true)).toEqual(["--port", "8190"]);
    expect(launcherArgs([...own, "--port", "8190"], false)).toEqual(["--port", "8190", "--no-packager"]);
    expect(launcherArgs(["--no-bundler", "--variant", "release"], true)).toEqual([
      "--no-bundler",
      "--variant",
      "release",
    ]);
  });

  test("asset types cover Expo's Metro config, and image sizes match Metro's reader", () => {
    const require = createRequire(join(repoRoot, "package.json"));
    const { getDefaultConfig } = require("expo/metro-config");
    const { assetExts } = getDefaultConfig(repoRoot).resolver as { assetExts: string[] };
    const defaults = createAssetExtensionSet();
    expect(assetExts.filter((ext) => !defaults.has(`.${ext}`))).toEqual([]);

    const withoutSvg = createAssetExtensionSet(["!.svg", "glsl"]);
    expect([withoutSvg.has(".svg"), withoutSvg.has(".glsl"), withoutSvg.has(".png")]).toEqual([false, true, true]);
    expect([isAssetPath("./a.svg"), isAssetPath("./a.svg?react"), isAssetPath("./a.svg?url")]).toEqual([
      true,
      false,
      true,
    ]);

    let from = require;
    for (const id of ["expo/package.json", "@expo/metro/package.json", "metro/package.json"]) {
      from = createRequire(realpathSync(from.resolve(id)));
    }
    const { getImageDimensions } = from("./src/lib/imageSize") as {
      getImageDimensions(type: string, content: Buffer, path: string): { width: number; height: number };
    };
    const bmp = Buffer.alloc(54);
    bmp.write("BM", 0, "ascii");
    bmp.writeUInt32LE(40, 14);
    bmp.writeInt32LE(7, 18);
    bmp.writeInt32LE(-9, 22);
    const psd = Buffer.alloc(26);
    psd.write("8BPS", 0, "ascii");
    psd.writeUInt16BE(1, 4);
    psd.writeUInt32BE(11, 14);
    psd.writeUInt32BE(13, 18);
    const svgs = [
      `<svg width="24" height="12"/>`,
      `<?xml version="1.0"?><!-- c --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="1" height="1"/></svg>`,
      `<svg width="1in" height='2.5pt'></svg>`,
      `<svg viewBox="0,0,30,20" width="45"></svg>`,
      `<svg viewBox="0 0 30 20" height="50" stroke-width="3" aria-label="a > b"></svg>`,
      `<svg width="100%" height="100%" viewBox="0 0 17.5 9"></svg>`,
    ];
    const samples: [string, Buffer][] = [
      ["png", PNG_2X2],
      ["jpg", PNG_2X2],
      ["bmp", bmp],
      ["psd", psd],
    ];
    for (const svg of svgs) samples.push(["svg", Buffer.from(svg)]);
    for (const [type, content] of samples) {
      const { width, height } = getImageDimensions(type, content, `a.${type}`);
      expect(readImageDimensions(content, `.${type}`)).toEqual({ width, height });
    }
  });

  test("asset discovery, binary image dimensions, AssetRegistry source, and Android/iOS writers", () => {
    expect(readImageDimensions(PNG_2X2, ".png")).toEqual({ width: 2, height: 2 });
    const dir = mkdtempSync(join(tmpdir(), "vn-assets-"));
    try {
      const assetsDir = join(dir, "assets");
      mkdirSync(assetsDir, { recursive: true });
      writeFileSync(join(assetsDir, "logo@2x.png"), PNG_2X2);
      writeFileSync(join(assetsDir, "logo@2x.android.png"), Buffer.concat([PNG_2X2, Buffer.from("A")]));

      const androidAsset = discoverAsset(join(assetsDir, "logo.png"), dir, "android")!;
      expect(androidAsset.scales).toEqual([2]);
      expect(androidAsset.width).toBe(1);
      expect(androidAsset.height).toBe(1);
      expect(androidAsset.files).toContain(join(assetsDir, "logo@2x.android.png"));
      expect(androidResourceIdentifier(androidAsset)).toBe("assets_logo");
      expect(assetModuleSource(androidAsset)).toContain("AssetRegistry.registerAsset");

      const writtenAndroid = writeReleaseAssets([androidAsset], join(dir, "out-android"), "android");
      expect(writtenAndroid.some((p) => p.endsWith("drawable-xhdpi/assets_logo.png"))).toBe(true);
      expect(writtenAndroid.some((p) => p.endsWith("raw/keep.xml"))).toBe(true);
      const other = { ...androidAsset, name: "banner" };
      expect(createAndroidKeepXml([androidAsset, other])).toBe(createAndroidKeepXml([other, androidAsset]));

      const iosAsset = discoverAsset(join(assetsDir, "logo.png"), dir, "ios")!;
      const writtenIos = writeReleaseAssets([iosAsset], join(dir, "out-ios"), "ios");
      expect(writtenIos[0]!).toEndWith("assets/assets/logo@2x.png");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("Platform.select constant folding in prod", () => {
    const src = `import { Platform } from "react-native";\nconst padding = Platform.select({ ios: 20, android: 10, default: 0 });`;
    expect(foldPlatformSelect(src, "a.ts", "ios")).toBe(
      `import { Platform } from "react-native";\nconst padding = (20);`,
    );
    expect(foldPlatformSelect(src, "a.ts", "android")).toBe(
      `import { Platform } from "react-native";\nconst padding = (10);`,
    );

    const nativeFallback = `import { Platform } from "react-native";\nconst x = Platform.select({ native: "N", web: "W" });`;
    expect(foldPlatformSelect(nativeFallback, "a.ts", "android")).toBe(
      `import { Platform } from "react-native";\nconst x = ("N");`,
    );

    // These edits have no source map, so what follows must stay on its line.
    const multiline = `import {\n  Platform,\n} from "react-native";\nconst a = Platform.select({\n  ios: 1,\n  android: call(\n    2,\n  ),\n});\nmark();`;
    for (const platform of ["ios", "android"] as const) {
      const lines = foldPlatformSelect(multiline, "a.ts", platform)!.split("\n");
      expect(lines.indexOf("mark();")).toBe(multiline.split("\n").indexOf("mark();"));
      if (platform === "android") expect(lines[6]).toBe("    2,");
    }

    const dynamicSpread = `import { Platform } from "react-native";\nconst y = Platform.select({ ...extra, ios: 1 });`;
    expect(foldPlatformSelect(dynamicSpread, "a.ts", "ios")).toBeNull();

    const unimported = `const z = Platform.select({ ios: 1, android: 2 });`;
    expect(foldPlatformSelect(unimported, "a.ts", "ios")).toBe("const z = (1);");
  });

  test("routes lose what only a server runs", () => {
    const route = [
      "export async function loader() {",
      "  return 1;",
      "}",
      "export const generateMetadata = () => ({}), unused = 1;",
      "export const generateMetadata2 = 1;",
      "export default function Route() {}",
    ];
    const kept = ["", "", "", ...route.slice(3)].join("\n");
    expect(removeServerExports(route.join("\n"), "/app/index.tsx", repoRoot)).toBe(kept);
    expect(removeServerExports("export const generateMetadata = 1;", "/app/index.tsx", repoRoot)).toBe("");
    expect(removeServerExports("export const loaders = 1;", "/app/index.tsx", repoRoot)).toBeNull();
  });

  test("expo-router env rewrite and require.context virtualizer filter platforms cleanly", () => {
    const dir = mkdtempSync(join(tmpdir(), "vn-router-"));
    try {
      const appDir = join(dir, "app");
      mkdirSync(join(appDir, "(tabs)"), { recursive: true });
      writeFileSync(join(appDir, "_layout.tsx"), "export default () => null;");
      writeFileSync(join(appDir, "index.tsx"), "export default () => null;");
      writeFileSync(join(appDir, "only.ios.tsx"), "export default () => null;");
      writeFileSync(join(appDir, "only.web.tsx"), "export default () => null;");
      writeFileSync(join(appDir, "(tabs)/home.tsx"), "export default () => null;");

      const fakeCtxFile = join(dir, "node_modules/expo-router/_ctx.android.js");
      const raw = `export const ctx = require.context(process.env.EXPO_ROUTER_APP_ROOT, true, /^(?:\\.\\/).*\\.[tj]sx?$/, process.env.EXPO_ROUTER_IMPORT_MODE);`;
      const registry = new Map<string, ContextDescriptor>();
      const opts = resolveNativeOptions({ root: dir, platform: "android", dev: true });

      const rewritten = transformExpoRouterAndRequireContext(raw, fakeCtxFile, opts, appDir, registry);
      expect(rewritten).not.toBeNull();
      expect(rewritten!).toContain(`require("virtual:vite-native/context/`);
      expect(registry.size).toBe(1);

      const desc = [...registry.values()][0]!;
      expect(desc.dir).toBe(appDir);
      const source = generateContextModuleSource(desc);
      expect(source).toContain("./_layout.tsx");
      expect(source).toContain("./index.tsx");
      expect(source).toContain("./(tabs)/home.tsx");
      expect(source).not.toContain("only.ios.tsx");
      expect(source).not.toContain("only.web.tsx");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("react-native barrel import rewriter handles ESM, CJS destructuring, and member require", () => {
    const src = `
      import { View, Platform as RNPlatform } from "react-native";
      const { Text } = require("react-native");
      const os = require("react-native").Platform.OS;
    `;
    const out = rewriteReactNativeImports(src, "comp.ts")!;
    expect(out).toContain(`import View from "react-native/Libraries/Components/View/View";`);
    expect(out).toContain(`import RNPlatform from "react-native/Libraries/Utilities/Platform";`);
    expect(out).toContain(`require("react-native/Libraries/Text/Text")`);
    expect(out).toContain(`require("react-native/Libraries/Utilities/Platform")`);
    expect(out).not.toContain(`from "react-native"`);

    const lineOfMark = (code: string) => code.split("\n").indexOf("mark();");
    for (const imports of [
      `import { View, Text, Image } from "react-native";`,
      `import {\n  View,\n  Text,\n} from "react-native";`,
      `export {\n  View,\n  Text,\n} from "react-native";`,
      `const {\n  View,\n  Text,\n} = require("react-native");`,
    ]) {
      const code = `${imports}\nmark();`;
      expect(lineOfMark(rewriteReactNativeImports(code, "a.ts")!)).toBe(lineOfMark(code));
    }
  });

  test("Expo config plugin Gradle & Xcode patchers are idempotent and cleanly reversible", () => {
    const gradle = `android {\n}\n\nreact {\n    autolinkLibrariesWithApp()\n}\n`;
    const once = applyGradleViteBundler(gradle, true);
    expect(once).toContain(`require.resolve('@alfayez-dev/vite-native/package.json')`);
    expect(once).toContain(`bundleCommand = "bundle"`);
    expect(once).toContain(`BundleHermesCTask`);
    expect(applyGradleViteBundler(once, true)).toBe(once);
    expect(applyGradleViteBundler(once, false).trim()).toBe(gradle.trim());

    const xcode = `export NODE_BINARY=$(command -v node)\n`;
    const xOnce = applyXcodeViteEnv(xcode, true);
    expect(xOnce).toContain(`export CLI_PATH=`);
    expect(xOnce).toContain(`export BUNDLE_COMMAND="bundle"`);
    expect(applyXcodeViteEnv(xOnce, true)).toBe(xOnce);
    expect(applyXcodeViteEnv(xOnce, false)).toBe(xcode);

    // Debug apps built for another port than 8081 are told so, and a later build for 8081 clears it.
    const dir = mkdtempSync(join(tmpdir(), "vn-xcode-env-"));
    try {
      const ipFor = (env: Record<string, string>) => {
        const base = { PATH: process.env.PATH ?? "", NODE_BINARY: "node", CONFIGURATION_BUILD_DIR: dir };
        const app = { WRAPPER_EXTENSION: "app", UNLOCALIZED_RESOURCES_FOLDER_PATH: ".", CONFIGURATION: "Debug" };
        const run = spawnSync("sh", ["-ec", xOnce], {
          cwd: repoRoot,
          env: { ...base, ...app, ...env },
          encoding: "utf8",
        });
        if (run.status !== 0) throw new Error(run.stderr);
        return existsSync(join(dir, "ip.txt")) ? readFileSync(join(dir, "ip.txt"), "utf8").trim() : null;
      };
      const port = { VITE_NATIVE_PORT: "8190", VITE_NATIVE_LAN_IP: "10.0.0.5" };
      expect(ipFor({ ...port, PLATFORM_NAME: "iphonesimulator" })).toBe("localhost:8190");
      expect(ipFor({ PLATFORM_NAME: "iphonesimulator" })).toBeNull();
      expect(ipFor({ ...port, PLATFORM_NAME: "iphoneos" })).toBe("10.0.0.5:8190");
      expect(ipFor({ ...port, PLATFORM_NAME: "iphoneos", CONFIGURATION: "Release" })).toBeNull();
      expect(ipFor({ ...port, PLATFORM_NAME: "iphonesimulator", WRAPPER_EXTENSION: "bundle" })).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("aliased @3x-only assets resolve cleanly without requiring a 1x file on disk", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vn-alias-asset-"));
    try {
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "alias-asset-test", private: true }));
      mkdirSync(join(dir, "src/assets"), { recursive: true });
      writeFileSync(join(dir, "src/assets/hero@3x.png"), PNG_2X2);

      const opts = resolveNativeOptions({ root: dir, platform: "android", dev: false });
      const { plugin, context } = createNativeResolvePlugin(opts, { "@app": join(dir, "src") });
      const resolved = await callResolveId(plugin, "@app/assets/hero.png", join(dir, "src/Screen.tsx"));

      expect(typeof resolved).toBe("string");
      expect(String(resolved)).toContain("\0vite-native:asset:");
      expect(context.assets.size).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("registers images where the installed React Native reads them", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "vn-registry-")));
    try {
      const write = (file: string, content = "") => {
        mkdirSync(join(dir, file, ".."), { recursive: true });
        writeFileSync(join(dir, file), content);
        return join(dir, file);
      };
      write("package.json", "{}");
      write("node_modules/react-native/package.json", JSON.stringify({ version: "0.86.3" }));
      const separate = write("node_modules/@react-native/assets-registry/registry.js");
      const resolveRegistry = () => {
        const { plugin } = createNativeResolvePlugin(resolveNativeOptions({ root: dir, platform: "android" }), {});
        return callResolveId(plugin, "react-native/asset-registry", join(dir, "logo.png"));
      };

      expect(await resolveRegistry()).toBe(separate);
      const builtIn = write("node_modules/react-native/src/asset-registry.js");
      expect(await resolveRegistry()).toBe(builtIn);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("never resolves an app's missing import from vite-native's own dependencies", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vn-missing-"));
    try {
      writeFileSync(join(dir, "package.json"), "{}");
      const { plugin } = createNativeResolvePlugin(resolveNativeOptions({ root: dir, platform: "android" }), {});
      expect(await callResolveId(plugin, "@babel/types", join(dir, "App.tsx"))).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
