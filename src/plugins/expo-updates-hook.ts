// Preloaded with `node --require` in Gradle and Xcode builds, so it must stay cheap until `expo-updates` runs.
import { mkdtempSync, rmSync } from "node:fs";
import Module from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NativePlatform } from "../core/adapter.ts";

type Load = (request: string, ...rest: unknown[]) => unknown;
type EmbedOptions = { platform: NativePlatform; entryFile: string; dev: boolean };

/** The module `expo-updates` uses to list a release's assets for `app.manifest`. */
const EXPO_UPDATES_CLI = "expo/internal/unstable-expo-updates-cli-exports";

const moduleWithLoad = Module as unknown as { _load: Load };
const load = moduleWithLoad._load;

const overrides: Record<string, unknown> = {
  createMetroServerAndBundleRequestAsync: async () => ({ server: { end() {} }, bundleRequest: {} }),
  exportEmbedAssetsAsync: async (_server: unknown, _request: unknown, root: string, options: EmbedOptions) => {
    const bundler = new URL("./bundler.js", import.meta.url).href;
    const { buildNativeBundle } = (await import(bundler)) as typeof import("../core/hermes.ts");
    const outDir = mkdtempSync(join(tmpdir(), "vite-native-updates-"));
    try {
      const { platform, entryFile, dev } = options;
      const built = await buildNativeBundle({ root, platform, entryFile, dev, bytecode: false, minify: false, outDir });
      console.log(`vite-native: listed ${built.assetCount} assets for expo-updates (${platform})`);
      return built.discoveredAssets;
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  },
};

moduleWithLoad._load = function (this: unknown, request, ...rest) {
  if (request !== EXPO_UPDATES_CLI) return load.call(this, request, ...rest);
  return new Proxy(overrides, {
    get: (own, key) => (key in own ? own[key as string] : (load(request, ...rest) as typeof own)[key as string]),
  });
};
