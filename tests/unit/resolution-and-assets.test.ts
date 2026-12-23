import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  androidResourceIdentifier,
  assetModuleSource,
  discoverAsset,
  readImageDimensions,
  writeReleaseAssets,
} from "../../src/core/assets.ts";
import { resolveNativeOptions } from "../../src/core/options.ts";
import { createNativeResolvePlugin, resolveWithPlatformExtensions } from "../../src/core/resolve.ts";
import { rewriteReactNativeImports } from "../../src/core/rn-imports.ts";
import { applyGradleViteBundler, applyXcodeViteEnv } from "../../src/plugins/expo.ts";
import { foldPlatformSelect } from "../../src/react-native/babel-compat.ts";
import {
  type ContextDescriptor,
  generateContextModuleSource,
  transformExpoRouterAndRequireContext,
} from "../../src/react-native/expo-router.ts";
import { PNG_2X2 } from "../support/fixtures.ts";

describe("Unit: Resolution, assets, expo-router & config patchers", () => {
  test("platform extension resolution prefers platform > native > generic", () => {
    const dir = mkdtempSync(join(tmpdir(), "vn-resolve-"));
    try {
      writeFileSync(join(dir, "Btn.tsx"), "");
      writeFileSync(join(dir, "Btn.native.tsx"), "");
      writeFileSync(join(dir, "Btn.ios.tsx"), "");
      expect(resolveWithPlatformExtensions(join(dir, "Btn"), "ios")).toBe(join(dir, "Btn.ios.tsx"));
      expect(resolveWithPlatformExtensions(join(dir, "Btn"), "android")).toBe(join(dir, "Btn.native.tsx"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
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
      expect(androidAsset.filesByScale.get(2)).toBe(join(assetsDir, "logo@2x.android.png"));
      expect(androidResourceIdentifier(androidAsset)).toBe("assets_logo");
      expect(assetModuleSource(androidAsset)).toContain("AssetRegistry.registerAsset");

      const writtenAndroid = writeReleaseAssets([androidAsset], join(dir, "out-android"), "android");
      expect(writtenAndroid.some((p) => p.endsWith("drawable-xhdpi/assets_logo.png"))).toBe(true);
      expect(writtenAndroid.some((p) => p.endsWith("raw/keep.xml"))).toBe(true);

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

    const dynamicSpread = `import { Platform } from "react-native";\nconst y = Platform.select({ ...extra, ios: 1 });`;
    expect(foldPlatformSelect(dynamicSpread, "a.ts", "ios")).toBeNull();

    const unimported = `const z = Platform.select({ ios: 1, android: 2 });`;
    expect(foldPlatformSelect(unimported, "a.ts", "ios")).toBeNull();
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
  });

  test("Expo config plugin Gradle & Xcode patchers are idempotent and cleanly reversible", () => {
    const gradle = `android {\n}\n\nreact {\n    autolinkLibrariesWithApp()\n}\n`;
    const once = applyGradleViteBundler(gradle, true);
    expect(once).toContain(`require.resolve('vite-native/package.json')`);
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
  });

  test("aliased @3x-only assets resolve cleanly without requiring a 1x file on disk", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vn-alias-asset-"));
    try {
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "alias-asset-test", private: true }));
      mkdirSync(join(dir, "src/assets"), { recursive: true });
      writeFileSync(join(dir, "src/assets/hero@3x.png"), PNG_2X2);

      const opts = resolveNativeOptions({ root: dir, platform: "android", dev: false });
      const { plugin, context } = createNativeResolvePlugin(opts, { "@app": join(dir, "src") });
      const hook = plugin.resolveId;
      const handler = typeof hook === "function" ? hook : hook!.handler;
      const resolved = await (
        handler as unknown as (
          this: { resolve(): Promise<null> },
          s: string,
          i?: string,
          o?: unknown,
        ) => Promise<unknown>
      ).call({ resolve: async () => null }, "@app/assets/hero.png", join(dir, "src/Screen.tsx"), {});

      expect(typeof resolved).toBe("string");
      expect(String(resolved)).toContain("\0vite-native:asset:");
      expect(context.assets.size).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
