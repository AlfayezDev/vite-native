import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import remapping, { type SourceMapInput } from "@jridgewell/remapping";
import type { Plugin } from "vite";
import type { NativeBundleManifest } from "../types/protocol.ts";
import type { RolldownFn, RolldownOutputChunk } from "../types/rolldown.ts";
import type { NativePlatform, ViteNativeOptions } from "./adapter.ts";
import { type DiscoveredAsset, writeReleaseAssets } from "./assets.ts";
import {
  buildNativeDefines,
  loadUserViteNativeConfig,
  mergeUserViteConfig,
  patchCopyPropsForHermes,
  resolveNativeOptions,
} from "./options.ts";
import { createNativeResolvePlugin, platformExtensions, VIRTUAL_ENTRY } from "./resolve.ts";
import { createNativeTransformPlugins, type TransformStats } from "./transform.ts";

export type NativeBuildOptions = ViteNativeOptions & {
  outDir?: string;
  bundleOutput?: string;
  sourcemapOutput?: string;
  assetsDest?: string;
  bytecode?: boolean;
  minify?: boolean;
  keepJs?: boolean;
  report?: boolean;
  plugins?: readonly Plugin[];
  alias?: Record<string, string>;
};

export type NativeBuildResult = {
  platform: NativePlatform;
  bundlePath: string;
  sourcemapPath: string;
  assetsDir: string;
  manifestPath: string;
  reportPath?: string;
  jsBytes: number;
  hbcBytes: number;
  moduleCount: number;
  assetCount: number;
  bundleMs: number;
  hermescMs: number;
  totalMs: number;
  transformStats: TransformStats;
  discoveredAssets: readonly DiscoveredAsset[];
  modules: readonly { id: string; renderedLength: number }[];
};

/**
 * Locates the version-matched `hermesc` binary by resolving `hermes-compiler` through `react-native` first
 * (matching `react-native-xcode.sh` so bytecode version always matches the app's Hermes VM).
 */
export function findHermesc(projectRoot: string): string {
  const appReq = createRequire(join(resolve(projectRoot), "package.json"));
  let compilerRoot: string | undefined;
  try {
    const rnPkg = appReq.resolve("react-native/package.json");
    compilerRoot = dirname(createRequire(rnPkg).resolve("hermes-compiler/package.json"));
  } catch {
    /* try direct app dep */
  }
  if (!compilerRoot) {
    try {
      compilerRoot = dirname(appReq.resolve("hermes-compiler/package.json"));
    } catch {
      /* try self fallback */
    }
  }
  if (!compilerRoot) {
    compilerRoot = dirname(createRequire(import.meta.url).resolve("hermes-compiler/package.json"));
  }
  const hostDir =
    process.platform === "darwin" ? "osx-bin" : process.platform === "win32" ? "win64-bin" : "linux64-bin";
  const binName = process.platform === "win32" ? "hermesc.exe" : "hermesc";
  const candidate = join(compilerRoot, "hermesc", hostDir, binName);
  if (!existsSync(candidate)) {
    throw new Error(`vite-native: hermesc binary not found at ${candidate}`);
  }
  return candidate;
}

export function compileToHermesBytecode(params: {
  projectRoot: string;
  jsPath: string;
  jsMapJson: string | undefined;
  hbcPath: string;
  hbcMapPath: string;
  optimize: boolean;
}): { hermescMs: number; hbcBytes: number } {
  const hermesc = findHermesc(params.projectRoot);
  const args = [
    "-emit-binary",
    ...(params.optimize ? ["-O"] : ["-Og"]),
    "-output-source-map",
    "-out",
    params.hbcPath,
    params.jsPath,
  ];
  const t0 = performance.now();
  const res = spawnSync(hermesc, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const hermescMs = performance.now() - t0;
  if (res.status !== 0) {
    throw new Error(`hermesc failed (exit ${res.status}):\n${res.stderr || res.stdout}`);
  }
  const emittedMapPath = `${params.hbcPath}.map`;
  if (existsSync(emittedMapPath)) {
    if (params.jsMapJson) {
      const hbcMap = JSON.parse(readFileSync(emittedMapPath, "utf8")) as SourceMapInput;
      const jsMap = JSON.parse(params.jsMapJson) as SourceMapInput;
      const composed = remapping([hbcMap, jsMap], () => null);
      writeFileSync(params.hbcMapPath, JSON.stringify(composed));
    } else if (emittedMapPath !== params.hbcMapPath) {
      writeFileSync(params.hbcMapPath, readFileSync(emittedMapPath));
    }
  }
  return { hermescMs, hbcBytes: statSync(params.hbcPath).size };
}

export function patchRolldownCopyPropsForHermes(code: string): string {
  return patchCopyPropsForHermes(code, "Rolldown");
}

async function loadRolldown(projectRoot: string): Promise<RolldownFn> {
  const tryLoadFrom = async (anchor: string): Promise<RolldownFn | undefined> => {
    try {
      const req = createRequire(anchor);
      const entry = req.resolve("rolldown");
      const mod = (await import(pathToFileURL(entry).href)) as { rolldown?: RolldownFn };
      return mod.rolldown;
    } catch {
      return undefined;
    }
  };
  const projectPkg = join(projectRoot, "package.json");
  const fromProject = await tryLoadFrom(projectPkg);
  if (fromProject) return fromProject;
  try {
    const vitePkg = createRequire(projectPkg).resolve("vite/package.json");
    const fromVite = await tryLoadFrom(vitePkg);
    if (fromVite) return fromVite;
  } catch {
    /* try self */
  }
  try {
    const selfVitePkg = createRequire(import.meta.url).resolve("vite/package.json");
    const fromSelfVite = await tryLoadFrom(selfVitePkg);
    if (fromSelfVite) return fromSelfVite;
  } catch {
    /* try direct */
  }
  const fromSelf = await tryLoadFrom(import.meta.url);
  if (fromSelf) return fromSelf;
  throw new Error("vite-native: could not resolve `rolldown` (expected via Vite 8)");
}

export async function buildNativeBundle(input: NativeBuildOptions): Promise<NativeBuildResult> {
  const tStart = performance.now();
  const rootDir = resolve(input.root ?? process.cwd());
  const userConfig =
    input.loadViteConfig === false
      ? { alias: {}, define: {} }
      : await loadUserViteNativeConfig(rootDir, input.dev ? "serve" : "build");
  const options = resolveNativeOptions(mergeUserViteConfig({ ...input, root: rootDir }, userConfig));
  const outDir = resolve(input.outDir ?? join(options.root, ".vite-native/dist", options.platform));
  mkdirSync(outDir, { recursive: true });

  const useBytecode = input.bytecode ?? !options.dev;
  const defaultBundleName =
    options.platform === "ios" ? "main.jsbundle" : useBytecode ? "index.hbc" : "index.android.bundle";
  const bundlePath = resolve(input.bundleOutput ?? join(outDir, defaultBundleName));
  const sourcemapPath = resolve(input.sourcemapOutput ?? `${bundlePath}.map`);
  const assetsDir = resolve(input.assetsDest ?? join(outDir, "assets"));
  mkdirSync(dirname(bundlePath), { recursive: true });
  mkdirSync(dirname(sourcemapPath), { recursive: true });

  const mergedAlias = { ...userConfig.alias, ...(input.alias ?? {}) };
  const { plugin: resolvePlugin, context: resolveCtx } = createNativeResolvePlugin(options, mergedAlias);
  const { plugins: transformPlugins, stats: transformStats } = createNativeTransformPlugins(options);

  const define = buildNativeDefines(options, userConfig.define);
  const minify = input.minify ?? !options.dev;
  const extraExts = options.adapter.extensions?.(options.platform) ?? [];

  const tBundle0 = performance.now();
  const rolldown = await loadRolldown(options.root);
  const bundle = await rolldown({
    input: VIRTUAL_ENTRY,
    cwd: options.root,
    platform: "neutral",
    treeshake: true,
    shimMissingExports: true,
    moduleTypes: { ".js": "jsx" },
    transform: {
      target: "es2022",
      define,
      jsx: { runtime: "automatic", development: options.dev },
    },
    resolve: {
      extensions: [...platformExtensions(options.platform, extraExts)],
      mainFields: ["react-native", "browser", "module", "main"],
      aliasFields: [["react-native"], ["browser"]],
      conditionNames: ["react-native", "import", "module", "default"],
      alias: Object.keys(mergedAlias).length > 0 ? mergedAlias : undefined,
    },
    plugins: [
      ...(input.plugins ?? []),
      resolvePlugin,
      ...transformPlugins,
      {
        name: "vite-native:hermes-copy-props",
        renderChunk(code: string) {
          const patched = patchRolldownCopyPropsForHermes(code);
          return patched === code ? null : { code: patched, map: null };
        },
      },
    ],
    onwarn(warning, defaultHandler) {
      if (
        warning.code === "CIRCULAR_DEPENDENCY" ||
        warning.code === "EVAL" ||
        warning.code === "THIS_IS_UNDEFINED" ||
        warning.code === "MODULE_LEVEL_DIRECTIVE"
      )
        return;
      if (warning.code === "SHIMMED_EXPORT" && warning.message?.includes("expo-modules-core/build/ts-declarations/"))
        return;
      defaultHandler(warning);
    },
  });

  const nodeEnv = options.dev ? "development" : "production";
  const banner = [
    `var __BUNDLE_START_TIME__ = globalThis.nativePerformanceNow ? globalThis.nativePerformanceNow() : Date.now();`,
    `var __DEV__ = ${options.dev ? "true" : "false"};`,
    `var global = globalThis;`,
    `var process = globalThis.process || (globalThis.process = {});`,
    `process.env = process.env || {};`,
    `process.env.NODE_ENV = process.env.NODE_ENV || "${nodeEnv}";`,
  ].join(" ");
  // UMD/CJS wrappers (e.g. `moment/locale/*`) guard their CJS branch with `typeof require === "function"`.
  // Rolldown rewrites static `require(...)` calls inside `__commonJSMin`, so bind a module-scoped fallback
  // `require` inside the IIFE without polluting `globalThis.require`.
  const intro = `var require = typeof globalThis.require === "function" ? globalThis.require : function(id) { throw new Error("Cannot find module '" + id + "'"); };`;

  const { output } = await bundle.generate({
    format: "iife",
    codeSplitting: false,
    sourcemap: true,
    minify,
    banner,
    intro,
  });
  await bundle.close();
  const bundleMs = performance.now() - tBundle0;

  const chunk = output.find((item): item is RolldownOutputChunk => item.type === "chunk");
  if (!chunk) {
    throw new Error("vite-native: Rolldown produced no output chunk");
  }

  const jsBytes = Buffer.byteLength(chunk.code, "utf8");
  const jsMapJson = chunk.map ? JSON.stringify(chunk.map) : undefined;
  const modules = Object.entries(chunk.modules ?? {})
    .map(([id, mod]) => ({
      id: id.startsWith("\0") ? id : relative(options.root, id),
      renderedLength: mod.renderedLength,
    }))
    .sort((a, b) => b.renderedLength - a.renderedLength);

  let hermescMs = 0;
  let hbcBytes = jsBytes;
  if (useBytecode) {
    const jsPath = `${bundlePath}.js`;
    writeFileSync(jsPath, chunk.code, "utf8");
    const compiled = compileToHermesBytecode({
      projectRoot: options.root,
      jsPath,
      jsMapJson,
      hbcPath: bundlePath,
      hbcMapPath: sourcemapPath,
      optimize: !options.dev,
    });
    hermescMs = compiled.hermescMs;
    hbcBytes = compiled.hbcBytes;
    if (!input.keepJs && existsSync(jsPath)) rmSync(jsPath, { force: true });
  } else {
    writeFileSync(bundlePath, chunk.code, "utf8");
    if (jsMapJson) writeFileSync(sourcemapPath, jsMapJson, "utf8");
  }

  const discoveredAssets = [...resolveCtx.assets.values()];
  const writtenAssets = writeReleaseAssets(discoveredAssets, assetsDir, options.platform);

  const bundleHash = createHash("sha256").update(readFileSync(bundlePath)).digest("hex");
  const manifestPath = join(outDir, "manifest.json");
  const manifest: NativeBundleManifest = {
    bundler: "vite-native-rolldown",
    platform: options.platform,
    dev: options.dev,
    bytecode: useBytecode,
    bundle: relative(outDir, bundlePath),
    bundleSha256: bundleHash,
    sourcemap: relative(outDir, sourcemapPath),
    jsBytes,
    hbcBytes,
    moduleCount: modules.length,
    assets: discoveredAssets.map((a) => ({
      name: a.name,
      type: a.type,
      httpServerLocation: a.httpServerLocation,
      scales: a.scales,
      hash: a.hash,
      width: a.width,
      height: a.height,
    })),
  };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  let reportPath: string | undefined;
  if (input.report) {
    reportPath = join(outDir, "report.json");
    writeFileSync(
      reportPath,
      `${JSON.stringify(
        {
          platform: options.platform,
          jsBytes,
          hbcBytes,
          bundleMs: Math.round(bundleMs),
          hermescMs: Math.round(hermescMs),
          moduleCount: modules.length,
          assetCount: writtenAssets.length,
          transformStats,
          topModules: modules.slice(0, 50),
        },
        null,
        2,
      )}\n`,
    );
  }

  return {
    platform: options.platform,
    bundlePath,
    sourcemapPath,
    assetsDir,
    manifestPath,
    reportPath,
    jsBytes,
    hbcBytes,
    moduleCount: modules.length,
    assetCount: writtenAssets.length,
    bundleMs,
    hermescMs,
    totalMs: performance.now() - tStart,
    transformStats,
    discoveredAssets,
    modules,
  };
}
