import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import remapping, { type SourceMapInput } from "@jridgewell/remapping";
import type { Plugin, ResolvedConfig } from "vite";
import type { NativeBundleManifest } from "../types/protocol.ts";
import type { RolldownFn, RolldownOutputChunk } from "../types/rolldown.ts";
import type { NativePlatform, ViteNativeOptions } from "./adapter.ts";
import { saveAnalysisCache } from "./analysis-cache.ts";
import { type DiscoveredAsset, writeReleaseAssets } from "./assets.ts";
import { setDefaultNodeEnv } from "./babel.ts";
import { platformExtensions } from "./files.ts";
import {
  applyMetroExportsToBundle,
  createMixedModulesPlugin,
  type ModuleSyntax,
  readModuleSyntax,
} from "./module-interop.ts";
import {
  buildNativeDefines,
  loadUserViteNativeConfig,
  mergeUserViteConfig,
  resolveNativeOptions,
  type UserViteNativeConfig,
} from "./options.ts";
import { loadOxc } from "./oxc.ts";
import { aliasFields } from "./packages.ts";
import { createNativeResolvePlugin, VIRTUAL_ENTRY } from "./resolve.ts";
import { separateStrictModules } from "./strict-mode.ts";
import { createNativeTransformPlugins, type TransformStats } from "./transform.ts";
import { createUserBuildPlugins, resolveUserPlugins } from "./user-plugins.ts";

export type NativeBuildOptions = ViteNativeOptions & {
  outDir?: string;
  bundleOutput?: string;
  sourcemapOutput?: string;
  assetsDest?: string;
  /** iOS Xcode asset catalog directory (`--asset-catalog-dest`). */
  assetCatalogDest?: string;
  bytecode?: boolean;
  minify?: boolean;
  keepJs?: boolean;
  report?: boolean;
  /**
   * Inject TC39 / Sentry `_sentryDebugIds` + source-map `debugId` UUID into release bundles.
   * `"auto"` (default) enables it automatically in release builds when `@sentry/react-native` is installed.
   */
  debugId?: boolean | "auto" | string;
  plugins?: readonly Plugin[];
  /** The config of a running `vite build`, whose plugins also apply to the native bundle. */
  viteConfig?: ResolvedConfig;
  alias?: Record<string, string>;
};

export type NativeBuildResult = {
  platform: NativePlatform;
  bundlePath: string;
  sourcemapPath: string;
  assetsDir: string;
  manifestPath: string;
  reportPath?: string;
  debugId?: string;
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

const DEBUG_ID_PLACEHOLDER = "00000000-0000-4000-8000-000000000000";

function hasSentryInstalled(projectRoot: string): boolean {
  try {
    createRequire(join(resolve(projectRoot), "package.json")).resolve("@sentry/react-native/package.json");
    return true;
  } catch {
    return false;
  }
}

function deterministicDebugId(code: string): string {
  const hex = createHash("sha256").update(code).digest("hex");
  const versionHex = `4${hex.slice(13, 16)}`;
  const variantNibble = ((Number.parseInt(hex.slice(16, 17), 16) & 0x3) | 0x8).toString(16);
  const variantHex = `${variantNibble}${hex.slice(17, 20)}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${versionHex}-${variantHex}-${hex.slice(20, 32)}`;
}

function attachDebugIdToMapJson(mapJson: string, debugId: string): string {
  return `${mapJson.slice(0, mapJson.lastIndexOf("}"))},"debugId":${JSON.stringify(debugId)}}`;
}

export function compileToHermesBytecode(params: {
  projectRoot: string;
  jsPath: string;
  jsMapJson: string | undefined;
  hbcPath: string;
  hbcMapPath: string;
  optimize: boolean;
  debugId?: string;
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
      writeFileSync(
        params.hbcMapPath,
        params.debugId ? JSON.stringify({ ...composed, debugId: params.debugId }) : JSON.stringify(composed),
      );
    } else {
      const raw = readFileSync(emittedMapPath, "utf8");
      const out = params.debugId ? attachDebugIdToMapJson(raw, params.debugId) : raw;
      if (emittedMapPath !== params.hbcMapPath || params.debugId) {
        writeFileSync(params.hbcMapPath, out);
      }
    }
  }
  return { hermescMs, hbcBytes: statSync(params.hbcPath).size };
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

function minifyBundle(code: string, map: object, projectRoot: string): { code: string; map: object } {
  const oxc = loadOxc(projectRoot);
  if (!oxc) throw new Error("vite-native: could not load Rolldown's minifier");
  const result = oxc.minifySync("index.js", code, {
    compress: { target: "es2022" },
    mangle: true,
    sourcemap: true,
    inputMap: map,
  });
  if (result.errors.length > 0) throw new Error(`vite-native: minifying failed: ${result.errors[0]!.message}`);
  return { code: result.code, map: result.map as object };
}

const listsSideEffects = new Map<string, boolean>();

/**
 * Metro runs every module it bundles. When a package lists the files that have side effects, Rolldown skips an
 * `index.js` that only re-exports, along with imports such as `import "./Asset.fx"` inside it.
 */
function runsLikeMetro(id: string): true | undefined {
  const root = /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/.exec(id)?.[0];
  if (!root) return undefined;
  let listed = listsSideEffects.get(root);
  if (listed === undefined) {
    try {
      const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { sideEffects?: unknown };
      listed = Array.isArray(pkg.sideEffects);
    } catch {
      listed = false;
    }
    listsSideEffects.set(root, listed);
  }
  return listed || undefined;
}

export async function buildNativeBundle(input: NativeBuildOptions): Promise<NativeBuildResult> {
  const tStart = performance.now();
  setDefaultNodeEnv(Boolean(input.dev));
  const rootDir = resolve(input.root ?? process.cwd());
  const userConfig: UserViteNativeConfig =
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
  const { plugins: transformPlugins, stats: transformStats } = createNativeTransformPlugins(options);

  const viteConfig =
    input.viteConfig ??
    (userConfig.plugins?.length ? await resolveUserPlugins(rootDir, userConfig.plugins, options.dev) : undefined);
  const userPlugins = viteConfig ? await createUserBuildPlugins(viteConfig, options.platform) : { pre: [], normal: [] };
  const resolvesImports = (plugin: Plugin) => Boolean(plugin.resolveId);
  const { plugin: resolvePlugin, context: resolveCtx } = createNativeResolvePlugin(options, mergedAlias, {
    before: [...(input.plugins ?? []), ...userPlugins.pre].some(resolvesImports),
    after: userPlugins.normal.some(resolvesImports),
  });

  const define = buildNativeDefines(options, userConfig.define);
  const minify = input.minify ?? !options.dev;

  const tBundle0 = performance.now();
  const rolldown = await loadRolldown(options.root);
  /** By the comment that Rolldown writes above each module. */
  const syntaxOf = new Map<string, () => ModuleSyntax>();
  const bundle = await rolldown({
    input: VIRTUAL_ENTRY,
    cwd: options.root,
    platform: "neutral",
    treeshake: { moduleSideEffects: runsLikeMetro },
    shimMissingExports: true,
    checks: { bundlerTimings: false },
    moduleTypes: { ".js": "jsx" },
    transform: {
      target: "es2022",
      define,
      // Set explicitly, so that `tsconfig.json` does not decide: Metro and `vite-native dev` do not read them from it.
      jsx: { runtime: "automatic", development: false, importSource: "react" },
      typescript: { onlyRemoveTypeImports: false },
    },
    resolve: {
      extensions: [...platformExtensions(options)],
      mainFields: options.resolve.mainFields,
      aliasFields: aliasFields(options),
      conditionNames: options.resolve.conditions,
      alias: Object.keys(mergedAlias).length > 0 ? mergedAlias : undefined,
    },
    plugins: [
      ...(input.plugins ?? []),
      ...userPlugins.pre,
      resolvePlugin,
      ...transformPlugins,
      ...userPlugins.normal,
      createMixedModulesPlugin(options),
      {
        name: "vite-native:metro-interop",
        async renderChunk(code, { modules }) {
          const idOf = new Map<string, string>();
          const known = new Map<string, ModuleSyntax>();
          const read = (id: string): ModuleSyntax => {
            const syntax = known.get(id) ?? readModuleSyntax(this.getModuleInfo(id)?.code ?? "", id, options);
            known.set(id, syntax);
            return syntax;
          };
          const listNames = async (id: string, seen: Set<string>): Promise<string[]> => {
            if (seen.has(id)) return [];
            seen.add(id);
            const { names, stars } = read(id).exports;
            const found = [...names];
            for (const star of stars) {
              const target = await this.resolve(star, id);
              if (target) found.push(...(await listNames(target.id, seen)));
            }
            return found;
          };
          for (const id of Object.keys(modules)) {
            const marker = id.startsWith("\0")
              ? id.replaceAll("\0", "\\0")
              : relative(options.root, id).replaceAll("\\", "/");
            idOf.set(marker, id);
            syntaxOf.set(marker, () => read(id));
          }
          const patched = await applyMetroExportsToBundle(code, async (marker) => {
            const id = idOf.get(marker);
            return id === undefined
              ? undefined
              : { ...read(id).exports, names: [...new Set(await listNames(id, new Set()))] };
          });
          return patched === code ? null : { code: patched, map: null };
        },
      } satisfies Plugin,
    ],
    onwarn(warning, defaultHandler) {
      if (
        warning.code === "CIRCULAR_DEPENDENCY" ||
        warning.code === "EVAL" ||
        warning.code === "THIS_IS_UNDEFINED" ||
        warning.code === "MODULE_LEVEL_DIRECTIVE" ||
        warning.code === "CONFIGURATION_FIELD_CONFLICT"
      )
        return;
      if (warning.code === "SHIMMED_EXPORT" && warning.message?.includes("node_modules/")) return;
      defaultHandler(warning);
    },
  });

  const nodeEnv = options.dev ? "development" : "production";
  const debugIdSetting = input.debugId ?? "auto";
  const wantDebugId =
    typeof debugIdSetting === "string" && debugIdSetting !== "auto"
      ? true
      : debugIdSetting === true || (debugIdSetting === "auto" && !options.dev && hasSentryInstalled(options.root));

  const bannerParts = [
    `var __BUNDLE_START_TIME__ = globalThis.nativePerformanceNow ? globalThis.nativePerformanceNow() : Date.now();`,
    `var __DEV__ = ${options.dev ? "true" : "false"};`,
    `var global = globalThis;`,
    `var process = globalThis.process || (globalThis.process = {});`,
    `process.env = process.env || {};`,
    `process.env.NODE_ENV = process.env.NODE_ENV || "${nodeEnv}";`,
    `if (!globalThis.__ExpoImportMetaRegistry) globalThis.__ExpoImportMetaRegistry = { url: "" };`,
  ];
  if (wantDebugId) {
    bannerParts.push(
      `var _sentryDebugIds,_sentryDebugIdIdentifier;void 0===_sentryDebugIds&&(_sentryDebugIds={});try{var _vnStack=(new Error).stack;_vnStack&&(_sentryDebugIds[_vnStack]="${DEBUG_ID_PLACEHOLDER}",_sentryDebugIdIdentifier="sentry-dbid-${DEBUG_ID_PLACEHOLDER}")}catch(_e){}`,
    );
  }
  const banner = bannerParts.join(" ");
  // UMD/CJS wrappers (e.g. `moment/locale/*`) guard their CJS branch with `typeof require === "function"`.
  // Rolldown rewrites static `require(...)` calls inside `__commonJSMin`, so bind a module-scoped fallback
  // `require` inside the IIFE without polluting `globalThis.require`.
  // Metro also gives ES modules a `module`, which code such as `if (module.hot)` reads.
  const intro = `var module = { exports: {} }, exports = module.exports; var require = typeof globalThis.require === "function" ? globalThis.require : function(id) { throw new Error("Cannot find module '" + id + "'"); };`;

  const { output } = await bundle.generate({
    format: "iife",
    codeSplitting: false,
    sourcemap: true,
    minify: false,
    banner,
    intro,
  });
  const chunk = output.find((item): item is RolldownOutputChunk => item.type === "chunk");
  if (!chunk) {
    throw new Error("vite-native: Rolldown produced no output chunk");
  }
  // `chunk.map` holds the same map, but parses all of it.
  const mapFile = output.find((item) => item.type === "asset" && item.fileName === chunk.sourcemapFileName);
  if (mapFile?.type !== "asset") throw new Error("vite-native: Rolldown produced no source map");
  const map = JSON.parse(String(mapFile.source)) as { mappings: string };
  const separated = separateStrictModules(
    chunk.code.replace(/\n\/\/# sourceMappingURL=.*\s*$/, "\n"),
    map.mappings,
    syntaxOf,
    options.babelPreset === "expo",
  );
  map.mappings = separated.mappings;
  const bundled = minify ? minifyBundle(separated.code, map, options.root) : { code: separated.code, map };
  await bundle.close();
  saveAnalysisCache(options);
  const bundleMs = performance.now() - tBundle0;

  let debugId: string | undefined;
  let finalJsCode = bundled.code;
  if (wantDebugId) {
    debugId =
      typeof debugIdSetting === "string" && debugIdSetting !== "auto"
        ? debugIdSetting
        : deterministicDebugId(bundled.code);
    finalJsCode = `${bundled.code.replaceAll(DEBUG_ID_PLACEHOLDER, debugId)}\n//# debugId=${debugId}\n`;
  }

  const jsBytes = Buffer.byteLength(finalJsCode, "utf8");
  const rawJsMapJson = JSON.stringify(bundled.map);
  const jsMapJson = debugId ? attachDebugIdToMapJson(rawJsMapJson, debugId) : rawJsMapJson;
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
    writeFileSync(jsPath, finalJsCode, "utf8");
    const compiled = compileToHermesBytecode({
      projectRoot: options.root,
      jsPath,
      jsMapJson,
      hbcPath: bundlePath,
      hbcMapPath: sourcemapPath,
      optimize: !options.dev,
      debugId,
    });
    hermescMs = compiled.hermescMs;
    hbcBytes = compiled.hbcBytes;
    if (!input.keepJs && existsSync(jsPath)) rmSync(jsPath, { force: true });
  } else {
    writeFileSync(bundlePath, finalJsCode, "utf8");
    if (jsMapJson) writeFileSync(sourcemapPath, jsMapJson, "utf8");
  }

  const discoveredAssets = [...resolveCtx.assets.values()];
  const writtenAssets = writeReleaseAssets(discoveredAssets, assetsDir, options.platform, {
    assetCatalogDest: input.assetCatalogDest,
  });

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
    ...(debugId ? { debugId } : {}),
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
