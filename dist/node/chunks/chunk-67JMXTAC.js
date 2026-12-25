import {
  VIRTUAL_ENTRY,
  aliasFields,
  applyMetroExportsToBundle,
  buildNativeDefines,
  createMixedModulesPlugin,
  createNativeResolvePlugin,
  createNativeTransformPlugins,
  createUserBuildPlugins,
  loadOxc,
  mergeUserViteConfig,
  platformExtensions,
  readModuleSyntax,
  readUserConfig,
  resolveNativeOptions,
  resolveUserPlugins,
  saveAnalysisCache,
  writeReleaseAssets
} from "./chunk-WCANA5ZN.js";
import {
  hasInstalledPackage,
  resolveFromAny,
  resolveFromApp,
  resolveRolldown,
  setDefaultNodeEnv
} from "./chunk-CGFU5IVA.js";

// src/core/hermes.ts
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import remapping from "@jridgewell/remapping";

// src/core/strict-mode.ts
var BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
var DIGITS = new Uint8Array(128);
for (let i = 0; i < BASE64.length; i++) DIGITS[BASE64.charCodeAt(i)] = i;
var COMMA = 44;
var SEMICOLON = 59;
function encodeVlq(value) {
  let rest = value < 0 ? -value << 1 | 1 : value << 1;
  let out = "";
  do {
    const digit = rest & 31;
    rest >>>= 5;
    out += BASE64[rest > 0 ? digit | 32 : digit];
  } while (rest > 0);
  return out;
}
function scanMappings(mappings, onLine) {
  const state = [0, 0, 0, 0];
  let field = 0;
  let value = 0;
  let shift = 0;
  onLine(0, state);
  for (let i = 0; i < mappings.length; i++) {
    const char = mappings.charCodeAt(i);
    if (char === SEMICOLON) {
      field = 0;
      onLine(i + 1, state);
    } else if (char === COMMA) {
      field = 0;
    } else {
      const digit = DIGITS[char];
      value |= (digit & 31) << shift;
      if (digit & 32) {
        shift += 5;
      } else {
        if (field > 0) state[field - 1] += value & 1 ? -(value >>> 1) : value >>> 1;
        field++;
        value = 0;
        shift = 0;
      }
    }
  }
  return state;
}
function shiftFirstSegment(text, changes) {
  const needed = Math.max(...changes.keys());
  for (const { 0: segment, index } of text.matchAll(/[^,;]+/g)) {
    const fields = segment.match(/[g-z0-9+/]*[A-Za-f]/g);
    if (fields.length <= needed) continue;
    for (const [field, change] of changes) {
      let value = 0;
      for (let i = 0; i < fields[field].length; i++) value |= (DIGITS[fields[field].charCodeAt(i)] & 31) << 5 * i;
      fields[field] = encodeVlq((value & 1 ? -(value >>> 1) : value >>> 1) + change);
    }
    return text.slice(0, index) + fields.join("") + text.slice(index + segment.length);
  }
  return void 0;
}
function moveMappings(mappings, order) {
  const edges = new Set(order.flatMap((block) => block ? [block.from, block.to] : []));
  const at = /* @__PURE__ */ new Map();
  let line = 0;
  const last = scanMappings(mappings, (start, state) => {
    if (edges.has(line)) at.set(line, { start, state: [...state] });
    line++;
  });
  const written = [0, 0, 0, 0];
  const out = order.map((block) => {
    const begin = block && at.get(block.from);
    const end = block && at.get(block.to);
    if (!block || !begin) return ";".repeat(block ? block.to - block.from - 1 : 0);
    let text = mappings.slice(begin.start, end ? end.start - 1 : mappings.length);
    const after = end?.state ?? last;
    const change = (field) => begin.state[field] - written[field];
    const moved = shiftFirstSegment(
      text,
      /* @__PURE__ */ new Map([
        [1, change(0)],
        [2, change(1)],
        [3, change(2)]
      ])
    );
    if (moved !== void 0) {
      text = moved;
      for (const field of [0, 1, 2]) written[field] = after[field];
    }
    const named = shiftFirstSegment(text, /* @__PURE__ */ new Map([[4, change(3)]]));
    if (named !== void 0) {
      text = named;
      written[3] = after[3];
    }
    return text;
  });
  return out.join(";");
}
var WRAPPED_CJS_RE = /^\tvar [\w$]+ = (?:\/\* @__PURE__ \*\/ )?__commonJSMin\(/;
var SHARED_NAME_RE = /^\tvar ([\w$]+) = (?=(?:\/\* @__PURE__ \*\/ )?(?:__esmMin|__exportAll|__commonJSMin)\()/;
function separateStrictModules(code, mappings, syntaxOf, strictModules) {
  const lines = code.split("\n");
  const starts = [];
  for (let i = 1; i < lines.length; i++) {
    const text2 = lines[i];
    if (text2.startsWith("// ") && lines[i - 1] === "" && syntaxOf.has(text2.slice(3))) {
      starts.push({ line: i, marker: text2.slice(3) });
    }
  }
  const end = lines.lastIndexOf("})();");
  if (starts.length === 0 || end < 0) throw new Error("vite-native: could not find the modules in Rolldown's output");
  const helpers = [];
  const loose = [];
  const strict = [];
  starts.forEach(({ line, marker }, index) => {
    const block = { from: line, to: starts[index + 1]?.line ?? end };
    const isCommonJs = WRAPPED_CJS_RE.test(lines[line + 1] ?? "");
    if (marker.startsWith("\\0rolldown/")) helpers.push(block);
    else ((isCommonJs ? syntaxOf.get(marker)().isStrict : strictModules) ? strict : loose).push(block);
  });
  const helper = lines.findIndex((line) => line.startsWith("	var __commonJSMin = "));
  if (helper >= 0) lines[helper] = lines[helper].replace("mod, mod.exports)", "mod, globalThis)");
  for (const { from } of strict) {
    const self = WRAPPED_CJS_RE.test(lines[from + 1] ?? "") && /, (this\$\d+)\) => \{$/.exec(lines[from + 1])?.[1];
    if (self) lines[from + 1] += ` ${self} = void 0;`;
  }
  const used = /* @__PURE__ */ new Set();
  for (const { from, to } of loose) {
    for (let i = from; i < to; i++) {
      for (const [name] of lines[i].matchAll(/\b(?:require_|init_)[\w$]+|[\w$]+_exports\b(?:\$\d+)?/g)) used.add(name);
    }
  }
  const shared = [];
  for (const { from, to } of strict) {
    for (let i = from; i < to; i++) {
      const name = SHARED_NAME_RE.exec(lines[i])?.[1];
      if (!name || !used.has(name)) continue;
      shared.push(name);
      lines[i] = lines[i].replace("var ", "    ");
    }
  }
  const head = { from: 0, to: starts[0].line };
  const open = `${shared.length > 0 ? `var ${shared.join(", ")};` : ""}(function() { "use strict";`;
  const text = (block) => lines.slice(block.from, block.to).join("\n");
  const tail = { from: end, to: lines.length };
  const inner = [open, ...strict, "})();"];
  const parts = [head, ...helpers, ...strictModules ? [...loose, ...inner] : [...inner, ...loose], tail];
  return {
    code: parts.map((part) => typeof part === "string" ? part : text(part)).join("\n"),
    mappings: moveMappings(
      mappings,
      parts.map((part) => typeof part === "string" ? null : part)
    )
  };
}

// src/core/hermes.ts
function findHermesc(projectRoot) {
  const reactNative = resolveFromApp(projectRoot, "react-native/package.json");
  const manifest = (reactNative && resolveFromAny([createRequire(reactNative)], "hermes-compiler/package.json")) ?? resolveFromApp(projectRoot, "hermes-compiler/package.json");
  if (!manifest) throw new Error("vite-native: could not find `hermes-compiler`, which comes with React Native");
  const hostDir = process.platform === "darwin" ? "osx-bin" : process.platform === "win32" ? "win64-bin" : "linux64-bin";
  const binName = process.platform === "win32" ? "hermesc.exe" : "hermesc";
  const candidate = join(dirname(manifest), "hermesc", hostDir, binName);
  if (!existsSync(candidate)) {
    throw new Error(`vite-native: hermesc binary not found at ${candidate}`);
  }
  return candidate;
}
var DEBUG_ID_PLACEHOLDER = "00000000-0000-4000-8000-000000000000";
function deterministicDebugId(code) {
  const hex = createHash("sha256").update(code).digest("hex");
  const versionHex = `4${hex.slice(13, 16)}`;
  const variantNibble = (Number.parseInt(hex.slice(16, 17), 16) & 3 | 8).toString(16);
  const variantHex = `${variantNibble}${hex.slice(17, 20)}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${versionHex}-${variantHex}-${hex.slice(20, 32)}`;
}
function attachDebugIdToMapJson(mapJson, debugId) {
  return `${mapJson.slice(0, mapJson.lastIndexOf("}"))},"debugId":${JSON.stringify(debugId)}}`;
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
async function loadRolldown(projectRoot) {
  const { rolldown } = await import(pathToFileURL(resolveRolldown("rolldown", projectRoot)).href);
  return rolldown;
}
function minifyBundle(code, map, projectRoot) {
  const result = loadOxc(projectRoot).minifySync("index.js", code, {
    compress: { target: "es2022" },
    mangle: true,
    sourcemap: true,
    inputMap: map
  });
  if (result.errors.length > 0) throw new Error(`vite-native: minifying failed: ${result.errors[0].message}`);
  return { code: result.code, map: result.map };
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
  setDefaultNodeEnv(Boolean(input.dev));
  const rootDir = resolve(input.root ?? process.cwd());
  const userConfig = await readUserConfig(input.loadViteConfig, rootDir, input.dev ? "serve" : "build");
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
  const { plugins: transformPlugins, stats: transformStats } = createNativeTransformPlugins(options);
  const viteConfig = input.viteConfig ?? (userConfig.plugins?.length ? await resolveUserPlugins(rootDir, userConfig.plugins, options.dev) : void 0);
  const userPlugins = viteConfig ? await createUserBuildPlugins(viteConfig, options.platform) : { pre: [], normal: [] };
  const resolvesImports = (plugin) => Boolean(plugin.resolveId);
  const { plugin: resolvePlugin, context: resolveCtx } = createNativeResolvePlugin(options, mergedAlias, {
    before: [...input.plugins ?? [], ...userPlugins.pre].some(resolvesImports),
    after: userPlugins.normal.some(resolvesImports)
  });
  const define = buildNativeDefines(options, userConfig.define);
  const minify = input.minify ?? !options.dev;
  const tBundle0 = performance.now();
  const rolldown = await loadRolldown(options.root);
  const syntaxOf = /* @__PURE__ */ new Map();
  const bundle = await rolldown({
    input: VIRTUAL_ENTRY,
    cwd: options.root,
    platform: "neutral",
    treeshake: options.adapter.trustsSideEffects ? true : { moduleSideEffects: runsLikeMetro },
    shimMissingExports: true,
    checks: { bundlerTimings: false },
    moduleTypes: { ".js": "jsx" },
    transform: {
      target: "es2022",
      define,
      // Set explicitly, so that `tsconfig.json` does not decide: Metro and `vite-native dev` do not read them from it.
      jsx: { runtime: "automatic", development: false, importSource: "react" },
      typescript: { onlyRemoveTypeImports: false }
    },
    resolve: {
      extensions: [...platformExtensions(options)],
      mainFields: options.resolve.mainFields,
      aliasFields: aliasFields(options),
      conditionNames: options.resolve.conditions,
      alias: Object.keys(mergedAlias).length > 0 ? mergedAlias : void 0
    },
    plugins: [
      ...input.plugins ?? [],
      ...userPlugins.pre,
      resolvePlugin,
      ...transformPlugins,
      ...userPlugins.normal,
      createMixedModulesPlugin(options),
      {
        name: "vite-native:metro-interop",
        async renderChunk(code, { modules: modules2 }) {
          const idOf = /* @__PURE__ */ new Map();
          const known = /* @__PURE__ */ new Map();
          const read = (id) => {
            const syntax = known.get(id) ?? readModuleSyntax(this.getModuleInfo(id)?.code ?? "", id, options);
            known.set(id, syntax);
            return syntax;
          };
          const listNames = async (id, seen) => {
            if (seen.has(id)) return [];
            seen.add(id);
            const { names, stars } = read(id).exports;
            const found = [...names];
            for (const star of stars) {
              const target = await this.resolve(star, id);
              if (target) found.push(...await listNames(target.id, seen));
            }
            return found;
          };
          for (const id of Object.keys(modules2)) {
            const marker = id.startsWith("\0") ? id.replaceAll("\0", "\\0") : relative(options.root, id).replaceAll("\\", "/");
            idOf.set(marker, id);
            syntaxOf.set(marker, () => read(id));
          }
          const patched = await applyMetroExportsToBundle(code, async (marker) => {
            const id = idOf.get(marker);
            return id === void 0 ? void 0 : { ...read(id).exports, names: [...new Set(await listNames(id, /* @__PURE__ */ new Set()))] };
          });
          return patched === code ? null : { code: patched, map: null };
        }
      }
    ],
    onwarn(warning, defaultHandler) {
      if (warning.code === "CIRCULAR_DEPENDENCY" || warning.code === "EVAL" || warning.code === "THIS_IS_UNDEFINED" || warning.code === "MODULE_LEVEL_DIRECTIVE" || warning.code === "CONFIGURATION_FIELD_CONFLICT")
        return;
      if (warning.code === "SHIMMED_EXPORT" && warning.message?.includes("node_modules/")) return;
      defaultHandler(warning);
    }
  });
  const nodeEnv = options.dev ? "development" : "production";
  const debugIdSetting = input.debugId ?? "auto";
  const wantDebugId = typeof debugIdSetting === "string" && debugIdSetting !== "auto" ? true : debugIdSetting === true || debugIdSetting === "auto" && !options.dev && hasInstalledPackage(options.root, "@sentry/react-native");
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
  const intro = `var module = { exports: {} }, exports = module.exports; var require = typeof globalThis.require === "function" ? globalThis.require : function(id) { throw new Error("Cannot find module '" + id + "'"); };`;
  const { output } = await bundle.generate({
    format: "iife",
    codeSplitting: false,
    sourcemap: true,
    minify: false,
    banner,
    intro
  });
  const chunk = output.find((item) => item.type === "chunk");
  if (!chunk) {
    throw new Error("vite-native: Rolldown produced no output chunk");
  }
  const mapFile = output.find((item) => item.type === "asset" && item.fileName === chunk.sourcemapFileName);
  if (mapFile?.type !== "asset") throw new Error("vite-native: Rolldown produced no source map");
  const map = JSON.parse(String(mapFile.source));
  const separated = separateStrictModules(
    chunk.code.replace(/\n\/\/# sourceMappingURL=.*\s*$/, "\n"),
    map.mappings,
    syntaxOf,
    options.babelPreset === "expo"
  );
  map.mappings = separated.mappings;
  const bundled = minify ? minifyBundle(separated.code, map, options.root) : { code: separated.code, map };
  await bundle.close();
  saveAnalysisCache(options);
  const bundleMs = performance.now() - tBundle0;
  let debugId;
  let finalJsCode = bundled.code;
  if (wantDebugId) {
    debugId = typeof debugIdSetting === "string" && debugIdSetting !== "auto" ? debugIdSetting : deterministicDebugId(bundled.code);
    finalJsCode = `${bundled.code.replaceAll(DEBUG_ID_PLACEHOLDER, debugId)}
//# debugId=${debugId}
`;
  }
  const jsBytes = Buffer.byteLength(finalJsCode, "utf8");
  const rawJsMapJson = JSON.stringify(bundled.map);
  const jsMapJson = debugId ? attachDebugIdToMapJson(rawJsMapJson, debugId) : rawJsMapJson;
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
  buildNativeBundle
};
