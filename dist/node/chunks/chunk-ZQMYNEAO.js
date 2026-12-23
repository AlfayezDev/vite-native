import {
  VIRTUAL_ENTRY,
  buildNativeDefines,
  createNativeResolvePlugin,
  createNativeTransformPlugins,
  createUserBuildPlugins,
  loadUserViteNativeConfig,
  mergeUserViteConfig,
  patchCopyPropsForHermes,
  platformExtensions,
  resolveNativeOptions,
  resolveUserPlugins,
  writeReleaseAssets
} from "./chunk-5KSMBN7O.js";

// src/core/hermes.ts
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import remapping from "@jridgewell/remapping";
function findHermesc(projectRoot) {
  const appReq = createRequire(join(resolve(projectRoot), "package.json"));
  let compilerRoot;
  try {
    const rnPkg = appReq.resolve("react-native/package.json");
    compilerRoot = dirname(createRequire(rnPkg).resolve("hermes-compiler/package.json"));
  } catch {
  }
  if (!compilerRoot) {
    try {
      compilerRoot = dirname(appReq.resolve("hermes-compiler/package.json"));
    } catch {
    }
  }
  if (!compilerRoot) {
    compilerRoot = dirname(createRequire(import.meta.url).resolve("hermes-compiler/package.json"));
  }
  const hostDir = process.platform === "darwin" ? "osx-bin" : process.platform === "win32" ? "win64-bin" : "linux64-bin";
  const binName = process.platform === "win32" ? "hermesc.exe" : "hermesc";
  const candidate = join(compilerRoot, "hermesc", hostDir, binName);
  if (!existsSync(candidate)) {
    throw new Error(`vite-native: hermesc binary not found at ${candidate}`);
  }
  return candidate;
}
var DEBUG_ID_PLACEHOLDER = "00000000-0000-4000-8000-000000000000";
function hasSentryInstalled(projectRoot) {
  try {
    createRequire(join(resolve(projectRoot), "package.json")).resolve("@sentry/react-native/package.json");
    return true;
  } catch {
    return false;
  }
}
function deterministicDebugId(code) {
  const hex = createHash("sha256").update(code).digest("hex");
  const versionHex = `4${hex.slice(13, 16)}`;
  const variantNibble = (Number.parseInt(hex.slice(16, 17), 16) & 3 | 8).toString(16);
  const variantHex = `${variantNibble}${hex.slice(17, 20)}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${versionHex}-${variantHex}-${hex.slice(20, 32)}`;
}
function attachDebugIdToMapJson(mapJson, debugId) {
  const parsed = JSON.parse(mapJson);
  parsed.debugId = debugId;
  return JSON.stringify(parsed);
}
function compileToHermesBytecode(params) {
  const hermesc = findHermesc(params.projectRoot);
  const args = [
    "-emit-binary",
    ...params.optimize ? ["-O"] : ["-Og"],
    "-output-source-map",
    "-out",
    params.hbcPath,
    params.jsPath
  ];
  const t0 = performance.now();
  const res = spawnSync(hermesc, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const hermescMs = performance.now() - t0;
  if (res.status !== 0) {
    throw new Error(`hermesc failed (exit ${res.status}):
${res.stderr || res.stdout}`);
  }
  const emittedMapPath = `${params.hbcPath}.map`;
  if (existsSync(emittedMapPath)) {
    if (params.jsMapJson) {
      const hbcMap = JSON.parse(readFileSync(emittedMapPath, "utf8"));
      const jsMap = JSON.parse(params.jsMapJson);
      const composed = remapping([hbcMap, jsMap], () => null);
      writeFileSync(
        params.hbcMapPath,
        params.debugId ? JSON.stringify({ ...composed, debugId: params.debugId }) : JSON.stringify(composed)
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
function patchRolldownCopyPropsForHermes(code) {
  return patchCopyPropsForHermes(code, "Rolldown");
}
async function loadRolldown(projectRoot) {
  const tryLoadFrom = async (anchor) => {
    try {
      const req = createRequire(anchor);
      const entry = req.resolve("rolldown");
      const mod = await import(pathToFileURL(entry).href);
      return mod.rolldown;
    } catch {
      return void 0;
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
  }
  try {
    const selfVitePkg = createRequire(import.meta.url).resolve("vite/package.json");
    const fromSelfVite = await tryLoadFrom(selfVitePkg);
    if (fromSelfVite) return fromSelfVite;
  } catch {
  }
  const fromSelf = await tryLoadFrom(import.meta.url);
  if (fromSelf) return fromSelf;
  throw new Error("vite-native: could not resolve `rolldown` (expected via Vite 8)");
}
var listsSideEffects = /* @__PURE__ */ new Map();
function runsLikeMetro(id) {
  const root = /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/.exec(id)?.[0];
  if (!root) return void 0;
  let listed = listsSideEffects.get(root);
  if (listed === void 0) {
    try {
      const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
      listed = Array.isArray(pkg.sideEffects);
    } catch {
      listed = false;
    }
    listsSideEffects.set(root, listed);
  }
  return listed || void 0;
}
async function buildNativeBundle(input) {
  const tStart = performance.now();
  const rootDir = resolve(input.root ?? process.cwd());
  const userConfig = input.loadViteConfig === false ? { alias: {}, define: {} } : await loadUserViteNativeConfig(rootDir, input.dev ? "serve" : "build");
  const options = resolveNativeOptions(mergeUserViteConfig({ ...input, root: rootDir }, userConfig));
  const outDir = resolve(input.outDir ?? join(options.root, ".vite-native/dist", options.platform));
  mkdirSync(outDir, { recursive: true });
  const useBytecode = input.bytecode ?? !options.dev;
  const defaultBundleName = options.platform === "ios" ? "main.jsbundle" : useBytecode ? "index.hbc" : "index.android.bundle";
  const bundlePath = resolve(input.bundleOutput ?? join(outDir, defaultBundleName));
  const sourcemapPath = resolve(input.sourcemapOutput ?? `${bundlePath}.map`);
  const assetsDir = resolve(input.assetsDest ?? join(outDir, "assets"));
  mkdirSync(dirname(bundlePath), { recursive: true });
  mkdirSync(dirname(sourcemapPath), { recursive: true });
  const mergedAlias = { ...userConfig.alias, ...input.alias ?? {} };
  const { plugin: resolvePlugin, context: resolveCtx } = createNativeResolvePlugin(options, mergedAlias);
  const { plugins: transformPlugins, stats: transformStats } = createNativeTransformPlugins(options);
  const viteConfig = input.viteConfig ?? (userConfig.plugins?.length ? await resolveUserPlugins(rootDir, userConfig.plugins, options.dev) : void 0);
  const userPlugins = viteConfig ? await createUserBuildPlugins(viteConfig, options.platform, options.dev) : { pre: [], normal: [] };
  const define = buildNativeDefines(options, userConfig.define);
  const minify = input.minify ?? !options.dev;
  const extraExts = options.adapter.extensions?.(options.platform) ?? [];
  const tBundle0 = performance.now();
  const rolldown = await loadRolldown(options.root);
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
      jsx: { runtime: "automatic", development: options.dev }
    },
    resolve: {
      extensions: [...platformExtensions(options.platform, extraExts)],
      mainFields: ["react-native", "browser", "module", "main"],
      aliasFields: [["react-native"], ["browser"]],
      conditionNames: ["react-native", "import", "module", "default"],
      alias: Object.keys(mergedAlias).length > 0 ? mergedAlias : void 0
    },
    plugins: [
      ...input.plugins ?? [],
      ...userPlugins.pre,
      resolvePlugin,
      ...transformPlugins,
      ...userPlugins.normal,
      {
        name: "vite-native:hermes-copy-props",
        renderChunk(code) {
          const patched = patchRolldownCopyPropsForHermes(code);
          return patched === code ? null : { code: patched, map: null };
        }
      }
    ],
    onwarn(warning, defaultHandler) {
      if (warning.code === "CIRCULAR_DEPENDENCY" || warning.code === "EVAL" || warning.code === "THIS_IS_UNDEFINED" || warning.code === "MODULE_LEVEL_DIRECTIVE")
        return;
      if (warning.code === "SHIMMED_EXPORT" && warning.message?.includes("node_modules/")) return;
      defaultHandler(warning);
    }
  });
  const nodeEnv = options.dev ? "development" : "production";
  const debugIdSetting = input.debugId ?? "auto";
  const wantDebugId = typeof debugIdSetting === "string" && debugIdSetting !== "auto" ? true : debugIdSetting === true || debugIdSetting === "auto" && !options.dev && hasSentryInstalled(options.root);
  const bannerParts = [
    `var __BUNDLE_START_TIME__ = globalThis.nativePerformanceNow ? globalThis.nativePerformanceNow() : Date.now();`,
    `var __DEV__ = ${options.dev ? "true" : "false"};`,
    `var global = globalThis;`,
    `var process = globalThis.process || (globalThis.process = {});`,
    `process.env = process.env || {};`,
    `process.env.NODE_ENV = process.env.NODE_ENV || "${nodeEnv}";`,
    `if (!globalThis.__ExpoImportMetaRegistry) globalThis.__ExpoImportMetaRegistry = { url: "" };`
  ];
  if (wantDebugId) {
    bannerParts.push(
      `var _sentryDebugIds,_sentryDebugIdIdentifier;void 0===_sentryDebugIds&&(_sentryDebugIds={});try{var _vnStack=(new Error).stack;_vnStack&&(_sentryDebugIds[_vnStack]="${DEBUG_ID_PLACEHOLDER}",_sentryDebugIdIdentifier="sentry-dbid-${DEBUG_ID_PLACEHOLDER}")}catch(_e){}`
    );
  }
  const banner = bannerParts.join(" ");
  const intro = `var require = typeof globalThis.require === "function" ? globalThis.require : function(id) { throw new Error("Cannot find module '" + id + "'"); };`;
  const { output } = await bundle.generate({
    format: "iife",
    codeSplitting: false,
    sourcemap: true,
    minify,
    banner,
    intro
  });
  await bundle.close();
  const bundleMs = performance.now() - tBundle0;
  const chunk = output.find((item) => item.type === "chunk");
  if (!chunk) {
    throw new Error("vite-native: Rolldown produced no output chunk");
  }
  let debugId;
  let finalJsCode = chunk.code;
  if (wantDebugId) {
    debugId = typeof debugIdSetting === "string" && debugIdSetting !== "auto" ? debugIdSetting : deterministicDebugId(chunk.code);
    finalJsCode = `${chunk.code.replaceAll(DEBUG_ID_PLACEHOLDER, debugId)}
//# debugId=${debugId}
`;
  }
  const jsBytes = Buffer.byteLength(finalJsCode, "utf8");
  const rawJsMapJson = chunk.map ? JSON.stringify(chunk.map) : void 0;
  const jsMapJson = rawJsMapJson && debugId ? attachDebugIdToMapJson(rawJsMapJson, debugId) : rawJsMapJson;
  const modules = Object.entries(chunk.modules ?? {}).map(([id, mod]) => ({
    id: id.startsWith("\0") ? id : relative(options.root, id),
    renderedLength: mod.renderedLength
  })).sort((a, b) => b.renderedLength - a.renderedLength);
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
      debugId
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
    assetCatalogDest: input.assetCatalogDest
  });
  const bundleHash = createHash("sha256").update(readFileSync(bundlePath)).digest("hex");
  const manifestPath = join(outDir, "manifest.json");
  const manifest = {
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
      height: a.height
    }))
  };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}
`);
  let reportPath;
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
          topModules: modules.slice(0, 50)
        },
        null,
        2
      )}
`
    );
  }
  return {
    platform: options.platform,
    bundlePath,
    sourcemapPath,
    assetsDir,
    manifestPath,
    reportPath,
    ...debugId ? { debugId } : {},
    jsBytes,
    hbcBytes,
    moduleCount: modules.length,
    assetCount: writtenAssets.length,
    bundleMs,
    hermescMs,
    totalMs: performance.now() - tStart,
    transformStats,
    discoveredAssets,
    modules
  };
}

export {
  findHermesc,
  compileToHermesBytecode,
  patchRolldownCopyPropsForHermes,
  buildNativeBundle
};
