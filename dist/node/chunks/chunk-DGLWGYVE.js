import {
  VIRTUAL_EMPTY,
  VIRTUAL_ENTRY,
  buildNativeDefines,
  createNativeResolvePlugin,
  createNativeTransformPlugins,
  discoverAsset,
  loadUserViteNativeConfig,
  loadVite,
  mergeUserViteConfig,
  parseAstSync,
  patchCopyPropsForHermes,
  platformExtensions,
  readStringLiteral,
  resolveMainModuleName,
  resolveNativeOptions,
  validatePort,
  walkAst,
  withViteSafeErrorCapture
} from "./chunk-IOVD4PA6.js";
import {
  parseHmrClientMessage,
  parseOpenStackFrameRequest,
  parseSymbolicateRequest
} from "./chunk-E73TPFPB.js";

// src/core/dev-server.ts
import { spawn } from "node:child_process";
import { existsSync, readFileSync as readFileSync2 } from "node:fs";
import { createRequire } from "node:module";
import { extname as extname2, join, resolve as resolve2 } from "node:path";

// src/core/dev-bundle.ts
import { readFileSync } from "node:fs";
import { extname, relative, resolve } from "node:path";
import remapping from "@jridgewell/remapping";
import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";
import { transformSync as esbuildTransformSync } from "esbuild";
var VIRTUAL_OPTIONAL_PREFIX = "\0vite-native:optional:";
var REGEX_PREV_KEYWORDS = /* @__PURE__ */ new Set([
  "return",
  "case",
  "throw",
  "in",
  "of",
  "typeof",
  "void",
  "delete",
  "new",
  "else",
  "do",
  "yield",
  "await"
]);
function isIdentCharCode(c) {
  return c >= 48 && c <= 57 || c >= 65 && c <= 90 || c >= 97 && c <= 122 || c === 95 || c === 36;
}
function extractStaticRequires(code) {
  const found = /* @__PURE__ */ new Set();
  const len = code.length;
  let i = 0;
  let canStartRegex = true;
  while (i < len) {
    const ch = code.charCodeAt(i);
    if (ch === 32 || ch === 9 || ch === 10 || ch === 13) {
      i++;
      continue;
    }
    if (ch === 47 && code.charCodeAt(i + 1) === 47) {
      i += 2;
      while (i < len && code.charCodeAt(i) !== 10) i++;
      continue;
    }
    if (ch === 47 && code.charCodeAt(i + 1) === 42) {
      i += 2;
      while (i + 1 < len && !(code.charCodeAt(i) === 42 && code.charCodeAt(i + 1) === 47)) i++;
      i += 2;
      continue;
    }
    if (ch === 47 && canStartRegex) {
      i++;
      let inClass = false;
      while (i < len) {
        const c = code.charCodeAt(i);
        if (c === 92) {
          i += 2;
          continue;
        }
        if (c === 10 || c === 13) break;
        if (c === 91) inClass = true;
        else if (c === 93) inClass = false;
        else if (c === 47 && !inClass) {
          i++;
          break;
        }
        i++;
      }
      while (i < len && isIdentCharCode(code.charCodeAt(i))) i++;
      canStartRegex = false;
      continue;
    }
    if (ch === 34 || ch === 39 || ch === 96) {
      const quote = ch;
      i++;
      while (i < len) {
        const c = code.charCodeAt(i);
        if (c === 92) {
          i += 2;
          continue;
        }
        if (c === quote) {
          i++;
          break;
        }
        i++;
      }
      canStartRegex = false;
      continue;
    }
    if (ch === 114 && code.startsWith("require", i)) {
      const prev = i > 0 ? code.charCodeAt(i - 1) : 0;
      const isSpread = prev === 46 && i >= 3 && code.charCodeAt(i - 2) === 46 && code.charCodeAt(i - 3) === 46;
      const isIdentPrev = isIdentCharCode(prev) || prev === 46 && !isSpread;
      const after = i + 7;
      const next = after < len ? code.charCodeAt(after) : 0;
      if (!isIdentPrev && !isIdentCharCode(next)) {
        let j = after;
        while (j < len && (code.charCodeAt(j) === 32 || code.charCodeAt(j) === 9 || code.charCodeAt(j) === 10 || code.charCodeAt(j) === 13))
          j++;
        if (code.charCodeAt(j) === 40) {
          j++;
          while (j < len && (code.charCodeAt(j) === 32 || code.charCodeAt(j) === 9 || code.charCodeAt(j) === 10 || code.charCodeAt(j) === 13))
            j++;
          const q = code.charCodeAt(j);
          if (q === 34 || q === 39) {
            const start = j + 1;
            j++;
            while (j < len && code.charCodeAt(j) !== q) {
              if (code.charCodeAt(j) === 92) j += 2;
              else j++;
            }
            if (code.charCodeAt(j) === q) {
              const rawSpec = code.slice(start, j);
              j++;
              while (j < len && (code.charCodeAt(j) === 32 || code.charCodeAt(j) === 9 || code.charCodeAt(j) === 10 || code.charCodeAt(j) === 13))
                j++;
              if (code.charCodeAt(j) === 41 && rawSpec.length > 0) {
                let spec = rawSpec;
                if (rawSpec.includes("\\")) {
                  try {
                    spec = JSON.parse(
                      `"${rawSpec.replace(/\\0(?![0-7])/g, "\\u0000").replace(/"/g, '\\"')}"`
                    );
                  } catch {
                  }
                }
                found.add(spec);
              }
            }
            i = j;
            canStartRegex = false;
            continue;
          }
        }
      }
    }
    if (isIdentCharCode(ch)) {
      const start = i;
      while (i < len && isIdentCharCode(code.charCodeAt(i))) i++;
      canStartRegex = REGEX_PREV_KEYWORDS.has(code.slice(start, i));
      continue;
    }
    canStartRegex = ch !== 41 && ch !== 93;
    i++;
  }
  return [...found];
}
function rewriteDynamicImportsForHermes(code, filename, projectRoot) {
  if (!code.includes("import(") && !/\bimport\s*\(/.test(code)) return code;
  const parsed = parseAstSync(code, filename, {
    sourceType: "unambiguous",
    allowReturnOutsideFunction: true,
    projectRoot
  });
  if (!parsed) return code;
  const replacements = [];
  walkAst(parsed.program, (node) => {
    if (node.type !== "ImportExpression" || node.start == null || node.end == null) return void 0;
    const spec = readStringLiteral(node.source);
    if (!spec) return void 0;
    replacements.push({
      start: node.start,
      end: node.end,
      text: `Promise.resolve().then(function(){var __m=require(${JSON.stringify(spec)});return __m&&__m.__esModule?__m:Object.assign({default:__m},__m&&typeof __m==="object"?__m:{});})`
    });
    return false;
  });
  if (replacements.length === 0) return code;
  replacements.sort((a, b) => b.start - a.start || b.end - a.end);
  let out = code;
  let lastStart = Number.POSITIVE_INFINITY;
  for (const rep of replacements) {
    if (rep.end > lastStart) continue;
    out = out.slice(0, rep.start) + rep.text + out.slice(rep.end);
    lastStart = rep.start;
  }
  return out;
}
function findTryGuardedRequires(code, filename, projectRoot) {
  const guarded = /* @__PURE__ */ new Set();
  if (!code.includes("try")) return guarded;
  const parsed = parseAstSync(code, filename, {
    sourceType: "unambiguous",
    allowReturnOutsideFunction: true,
    projectRoot
  });
  if (!parsed) return guarded;
  walkAst(parsed.program, (node) => {
    if (node.type !== "TryStatement") return void 0;
    const block = node.block;
    if (!block) return void 0;
    walkAst(block, (inner) => {
      if (inner.type !== "CallExpression") return void 0;
      const callee = inner.callee;
      const args = Array.isArray(inner.arguments) ? inner.arguments : [];
      if (callee?.type === "Identifier" && callee.name === "require" && args.length === 1) {
        const spec = readStringLiteral(args[0]);
        if (spec) guarded.add(spec);
      }
      return void 0;
    });
    return void 0;
  });
  return guarded;
}
function devRuntimePrelude(dev, entryId, useReactFastRefresh) {
  return `var __BUNDLE_START_TIME__ = globalThis.nativePerformanceNow ? globalThis.nativePerformanceNow() : Date.now();
var __DEV__ = ${dev ? "true" : "false"};
var global = globalThis;
(function () {
  var registry = Object.create(null);
  var cache = Object.create(null);
  var inverseDeps = Object.create(null);
  var acceptCallbacks = Object.create(null);
  var disposeCallbacks = Object.create(null);
  var ENTRY_ID = ${JSON.stringify(entryId)};
  var USE_FAST_REFRESH = ${useReactFastRefresh ? "true" : "false"};
  var refreshTimer = null;
  var CYCLE = {};

  function noopReg() {}
  function noopSig() { return function (t) { return t; }; }

  function getRefresh() {
    if (!USE_FAST_REFRESH) return null;
    return globalThis.__ReactRefresh || null;
  }

  function isNodeModule(id) {
    return id.indexOf("/node_modules/") !== -1 || id.indexOf("\\\\node_modules\\\\") !== -1 || id.charCodeAt(0) === 0;
  }

  function isExportSafeToAccess(exportsObj, key) {
    if (!exportsObj || typeof exportsObj !== "object") return false;
    if (exportsObj.__esModule) return true;
    var desc = Object.getOwnPropertyDescriptor(exportsObj, key);
    return !desc || desc.get == null;
  }

  function isReactRefreshBoundary(Refresh, exportsObj) {
    if (!Refresh) return false;
    if (Refresh.isLikelyComponentType(exportsObj)) return true;
    if (exportsObj == null || typeof exportsObj !== "object") return false;
    var hasExports = false;
    var allComponents = true;
    for (var key in exportsObj) {
      if (key === "__esModule") continue;
      hasExports = true;
      if (!isExportSafeToAccess(exportsObj, key)) return false;
      if (!Refresh.isLikelyComponentType(exportsObj[key])) allComponents = false;
    }
    return hasExports && allComponents;
  }

  function getRefreshSignature(Refresh, exportsObj) {
    var sig = [Refresh.getFamilyByType(exportsObj)];
    if (exportsObj == null || typeof exportsObj !== "object") return sig;
    for (var key in exportsObj) {
      if (key === "__esModule" || !isExportSafeToAccess(exportsObj, key)) continue;
      sig.push(key);
      sig.push(Refresh.getFamilyByType(exportsObj[key]));
    }
    return sig;
  }

  function shouldInvalidateBoundary(Refresh, prevExports, nextExports) {
    var a = getRefreshSignature(Refresh, prevExports);
    var b = getRefreshSignature(Refresh, nextExports);
    if (a.length !== b.length) return true;
    for (var i = 0; i < b.length; i++) {
      if (a[i] !== b[i]) return true;
    }
    return false;
  }

  function registerExportsForRefresh(Refresh, exportsObj, id) {
    if (!Refresh || isNodeModule(id)) return;
    Refresh.register(exportsObj, id + " %exports%");
    if (exportsObj == null || typeof exportsObj !== "object") return;
    for (var key in exportsObj) {
      if (key === "__esModule" || !isExportSafeToAccess(exportsObj, key)) continue;
      Refresh.register(exportsObj[key], id + " %exports% " + key);
    }
  }

  function createHot(id) {
    return {
      accept: function (cb) {
        acceptCallbacks[id] = typeof cb === "function" ? cb : true;
      },
      dispose: function (cb) {
        if (typeof cb === "function") (disposeCallbacks[id] || (disposeCallbacks[id] = [])).push(cb);
      },
      invalidate: function () {},
    };
  }

  function addInverse(childId, parentId) {
    var list = inverseDeps[childId];
    if (!list) inverseDeps[childId] = [parentId];
    else if (list.indexOf(parentId) === -1) list.push(parentId);
  }

  function define(id, factory, deps) {
    registry[id] = { factory: factory, deps: deps || {} };
    if (deps) {
      for (var k in deps) addInverse(deps[k], id);
    }
  }

  function load(id) {
    if (cache[id]) return cache[id].exports;
    var entry = registry[id];
    if (!entry) throw new Error("[vite-native] Module not found in dev bundle: " + id);
    var mod = { exports: {}, id: id, hot: createHot(id) };
    cache[id] = mod;
    var localRequire = function (spec) {
      var target = entry.deps[spec];
      if (!target) throw new Error("[vite-native] Unresolved require(" + JSON.stringify(spec) + ") from " + id);
      addInverse(target, id);
      return load(target);
    };
    var slash = id.lastIndexOf("/");
    var dir = slash >= 0 ? id.slice(0, slash) : ".";
    var Refresh = getRefresh();
    var reg = Refresh && !isNodeModule(id)
      ? function (type, name) { Refresh.register(type, id + " " + name); }
      : noopReg;
    var sig = Refresh && !isNodeModule(id) ? Refresh.createSignatureFunctionForTransform : noopSig;
    try {
      entry.factory.call(mod.exports, localRequire, mod.exports, mod, id, dir, reg, sig);
    } catch (err) {
      delete cache[id];
      throw err;
    }
    registerExportsForRefresh(Refresh, mod.exports, id);
    return mod.exports;
  }

  function evalFactory(id, code) {
    var wrapped = "(function(require, exports, module, __filename, __dirname, $RefreshReg$, $RefreshSig$) {\\n" + code + "\\n})";
    if (typeof globalThis.globalEvalWithSourceUrl === "function") {
      return globalThis.globalEvalWithSourceUrl(wrapped, id);
    }
    return (0, eval)(wrapped);
  }

  function scheduleReactRefresh(Refresh) {
    if (typeof setTimeout === "function") {
      if (refreshTimer !== null) return;
      refreshTimer = setTimeout(function () {
        refreshTimer = null;
        Refresh.performReactRefresh();
      }, 30);
    } else {
      Refresh.performReactRefresh();
    }
  }

  function runDisposes(id) {
    var list = disposeCallbacks[id];
    if (list) {
      for (var i = 0; i < list.length; i++) {
        try { list[i](); } catch (_) {}
      }
      delete disposeCallbacks[id];
    }
  }

  function apply(patches, changedIds, serverInverseDeps) {
    for (var i = 0; i < patches.length; i++) {
      var p = patches[i];
      registry[p.id] = { factory: evalFactory(p.id, p.code), deps: p.deps || {} };
      if (p.deps) {
        for (var k in p.deps) addInverse(p.deps[k], p.id);
      }
    }
    if (serverInverseDeps) {
      for (var child in serverInverseDeps) {
        var parents = serverInverseDeps[child];
        if (Array.isArray(parents)) {
          for (var pi = 0; pi < parents.length; pi++) addInverse(child, parents[pi]);
        }
      }
    }

    var Refresh = getRefresh();
    var roots = [];
    for (var ci = 0; ci < changedIds.length; ci++) {
      if (cache[changedIds[ci]]) roots.push(changedIds[ci]);
    }
    if (roots.length === 0) return true;

    var refreshBoundaries = Object.create(null);
    var visited = Object.create(null);
    var stack = Object.create(null);
    var order = [];
    var bailed = false;

    function visit(id) {
      if (bailed) return;
      if (stack[id]) throw CYCLE;
      if (visited[id]) return;
      stack[id] = true;
      var mod = cache[id];
      var canAccept = Boolean(acceptCallbacks[id]);
      if (!canAccept && Refresh && mod && isReactRefreshBoundary(Refresh, mod.exports)) {
        canAccept = true;
        refreshBoundaries[id] = true;
      }
      if (!canAccept) {
        var parents = inverseDeps[id] || [];
        var liveParents = [];
        for (var pIdx = 0; pIdx < parents.length; pIdx++) {
          if (cache[parents[pIdx]]) liveParents.push(parents[pIdx]);
        }
        if (liveParents.length === 0) {
          bailed = true;
          stack[id] = false;
          return;
        }
        for (var lp = 0; lp < liveParents.length; lp++) {
          visit(liveParents[lp]);
        }
      }
      stack[id] = false;
      visited[id] = true;
      order.push(id);
    }

    try {
      for (var r = 0; r < roots.length; r++) visit(roots[r]);
    } catch (e) {
      if (e === CYCLE) return false;
      throw e;
    }
    if (bailed) return false;

    order.reverse();
    var seen = Object.create(null);
    var didRefresh = false;

    for (var u = 0; u < order.length; u++) {
      var modId = order[u];
      if (seen[modId]) continue;
      seen[modId] = true;
      var prevExports = cache[modId] ? cache[modId].exports : undefined;
      var prevAccept = acceptCallbacks[modId];
      runDisposes(modId);
      delete cache[modId];
      var nextExports = load(modId);
      if (typeof prevAccept === "function") {
        prevAccept(nextExports);
      }
      if (refreshBoundaries[modId] && Refresh) {
        didRefresh = true;
        var stillBoundary = isReactRefreshBoundary(Refresh, nextExports);
        var invalidated = !stillBoundary || shouldInvalidateBoundary(Refresh, prevExports, nextExports);
        if (invalidated) {
          var parentList = inverseDeps[modId] || [];
          var live = [];
          for (var j = 0; j < parentList.length; j++) {
            if (cache[parentList[j]]) live.push(parentList[j]);
          }
          if (live.length === 0) return false;
          for (var m = 0; m < live.length; m++) {
            var pid = live[m];
            if (acceptCallbacks[pid] || isReactRefreshBoundary(Refresh, cache[pid].exports)) {
              refreshBoundaries[pid] = true;
              order.push(pid);
            } else {
              return false;
            }
          }
        }
      }
    }

    if (didRefresh && Refresh) {
      scheduleReactRefresh(Refresh);
    }
    return true;
  }

  globalThis.__vn_define = define;
  globalThis.__vn_require = load;
  globalThis.__vn_apply = apply;
})();
`;
}
function esbuildLoaderFor(id) {
  const ext = extname(id).toLowerCase();
  if (ext === ".ts" || ext === ".mts" || ext === ".cts") return "ts";
  if (ext === ".tsx") return "tsx";
  if (ext === ".jsx" || ext === ".js" || ext === ".mjs" || ext === ".cjs") return "jsx";
  return "js";
}
function countLines(text) {
  let count = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return count;
}
function patchEsbuildCopyPropsForHermes(code) {
  return patchCopyPropsForHermes(code, "esbuild");
}
var NativeDevBundler = class {
  options;
  env;
  resolveCtx;
  modules = /* @__PURE__ */ new Map();
  importers = /* @__PURE__ */ new Map();
  lastBundle = null;
  define;
  patchSeq = 0;
  constructor(options, env, resolveCtx, extraDefine = {}) {
    this.options = options;
    this.env = env;
    this.resolveCtx = resolveCtx;
    this.define = {
      ...buildNativeDefines(options, extraDefine),
      "import.meta.hot": "module.hot"
    };
  }
  get assets() {
    return this.resolveCtx.assets;
  }
  async resolveDep(spec, importer, optional = false) {
    const resolved = await this.env.pluginContainer.resolveId(spec, importer);
    if (!resolved) {
      if (optional) return `${VIRTUAL_OPTIONAL_PREFIX}${spec}`;
      throw new Error(`[vite-native] Could not resolve ${JSON.stringify(spec)} from ${importer}`);
    }
    const clean = resolved.id.split("?")[0] ?? resolved.id;
    if (clean === "\0__vite-browser-external" || clean.startsWith("__vite-browser-external")) {
      return VIRTUAL_EMPTY;
    }
    if (clean.startsWith("__vite-optional-peer-dep:") || clean.startsWith("\0__vite-optional-peer-dep:")) {
      return `${VIRTUAL_OPTIONAL_PREFIX}${spec}`;
    }
    if (resolved.external) {
      return optional ? `${VIRTUAL_OPTIONAL_PREFIX}${spec}` : VIRTUAL_EMPTY;
    }
    return clean;
  }
  matchesIdFilter(filterId, id) {
    if (!filterId) return true;
    if (filterId instanceof RegExp) return filterId.test(id);
    if (typeof filterId === "object") {
      const idObj = filterId;
      if (idObj.include && !idObj.include.test(id)) return false;
      if (idObj.exclude?.some((re) => re.test(id))) return false;
    }
    return true;
  }
  extractHookCode(out) {
    if (typeof out === "string") return out;
    if (out && typeof out === "object" && "code" in out && typeof out.code === "string") {
      return out.code;
    }
    return null;
  }
  async runPluginLoad(id) {
    for (const plugin of this.env.config.plugins) {
      if (plugin.name.startsWith("vite:") || plugin.name.startsWith("builtin:")) continue;
      const hook = plugin.load;
      if (!hook) continue;
      const filter = typeof hook === "function" ? void 0 : hook.filter;
      if (!this.matchesIdFilter(filter?.id, id)) continue;
      const handler = typeof hook === "function" ? hook : hook.handler;
      const code = this.extractHookCode(await handler.call({}, id));
      if (code !== null) return code;
    }
    if (id.startsWith("\0")) {
      return this.extractHookCode(await this.env.pluginContainer.load(id));
    }
    return null;
  }
  async runPluginTransform(rawCode, id) {
    let code = rawCode;
    const maps = [];
    for (const plugin of this.env.config.plugins) {
      if (plugin.name.startsWith("vite:") || plugin.name.startsWith("builtin:")) continue;
      const hook = plugin.transform;
      if (!hook) continue;
      const handler = typeof hook === "function" ? hook : hook.handler;
      const filter = typeof hook === "function" ? void 0 : hook.filter;
      if (!this.matchesIdFilter(filter?.id, id)) continue;
      if (filter?.code) {
        const codeObj = filter.code;
        if (codeObj.include && !codeObj.include.test(code)) continue;
      }
      const out = await handler.call({}, code, id);
      if (typeof out === "string") {
        code = out;
      } else if (out && typeof out === "object" && "code" in out && typeof out.code === "string") {
        code = out.code;
        if ("map" in out && out.map) {
          maps.push(out.map);
        }
      }
    }
    const composed = maps.length === 0 ? null : maps.length === 1 ? maps[0] ?? null : remapping(maps.slice().reverse(), () => null);
    return { code, map: composed };
  }
  async compileModule(id) {
    if (id === VIRTUAL_EMPTY) {
      return { id, code: "module.exports = {};", deps: {}, map: null, rawMap: null, lineCount: 1 };
    }
    if (id.startsWith(VIRTUAL_OPTIONAL_PREFIX)) {
      const missing = id.slice(VIRTUAL_OPTIONAL_PREFIX.length);
      return {
        id,
        code: `throw new Error(${JSON.stringify(`Cannot find optional module ${JSON.stringify(missing)}`)});`,
        deps: {},
        map: null,
        rawMap: null,
        lineCount: 1
      };
    }
    if (id.endsWith(".json") && !id.startsWith("\0")) {
      const json = readFileSync(id, "utf8");
      const code = `module.exports = ${json.trim()};`;
      return { id, code, deps: {}, map: null, rawMap: null, lineCount: countLines(code) };
    }
    const rawCode = await this.runPluginLoad(id) ?? readFileSync(id, "utf8");
    const { code: transformedCode, map: transformMap } = await this.runPluginTransform(rawCode, id);
    const loader = id.startsWith("\0") ? id.endsWith(".ts") ? "ts" : "js" : esbuildLoaderFor(id);
    const cjs = esbuildTransformSync(transformedCode, {
      loader,
      format: "cjs",
      target: "es2022",
      jsx: "automatic",
      jsxDev: this.options.dev,
      sourcemap: "external",
      sourcefile: id,
      define: this.define,
      keepNames: true
    });
    const cjsCode = rewriteDynamicImportsForHermes(patchEsbuildCopyPropsForHermes(cjs.code), id, this.options.root);
    let rawMap = null;
    if (transformMap && cjs.map) {
      rawMap = remapping([cjs.map, transformMap], () => null);
    } else if (cjs.map) {
      rawMap = JSON.parse(cjs.map);
    }
    const composedMap = rawMap ? new TraceMap(rawMap) : null;
    const specs = extractStaticRequires(cjsCode);
    const optionalSpecs = specs.length > 0 && cjsCode.includes("try") ? findTryGuardedRequires(cjsCode, id, this.options.root) : null;
    const deps = {};
    const resolvedList = await Promise.all(
      specs.map(async (spec) => [spec, await this.resolveDep(spec, id, optionalSpecs?.has(spec) ?? false)])
    );
    for (const [spec, target] of resolvedList) deps[spec] = target;
    return {
      id,
      code: cjsCode,
      deps,
      map: composedMap,
      rawMap,
      lineCount: countLines(cjsCode)
    };
  }
  recordEdges(mod) {
    for (const target of Object.values(mod.deps)) {
      let set = this.importers.get(target);
      if (!set) {
        set = /* @__PURE__ */ new Set();
        this.importers.set(target, set);
      }
      set.add(mod.id);
    }
  }
  async ensureGraph(roots) {
    const visited = /* @__PURE__ */ new Set();
    const newlyCompiled = [];
    const queue = [...roots];
    while (queue.length > 0) {
      const wave = [];
      while (queue.length > 0) {
        const id = queue.shift();
        if (visited.has(id)) continue;
        visited.add(id);
        wave.push(id);
      }
      if (wave.length === 0) break;
      const compiledWave = await Promise.all(
        wave.map(async (id) => {
          const cached = this.modules.get(id);
          if (cached) return { mod: cached, fresh: false };
          const mod = await this.compileModule(id);
          this.modules.set(id, mod);
          this.recordEdges(mod);
          return { mod, fresh: true };
        })
      );
      for (const { mod, fresh } of compiledWave) {
        if (fresh) newlyCompiled.push(mod);
        for (const depId of Object.values(mod.deps)) {
          if (!visited.has(depId)) queue.push(depId);
        }
      }
    }
    return newlyCompiled;
  }
  async buildBundle(entryOverride) {
    const t0 = performance.now();
    const entryId = entryOverride ? resolve(this.options.root, entryOverride) : VIRTUAL_ENTRY;
    await this.ensureGraph([entryId]);
    const useFastRefresh = this.options.adapter.useReactFastRefresh?.(this.options) ?? false;
    const prelude = devRuntimePrelude(this.options.dev, entryId, useFastRefresh);
    const parts = [prelude];
    const lineTable = [];
    const sections = [];
    let currentLine = countLines(prelude);
    for (const mod of this.modules.values()) {
      const header = `__vn_define(${JSON.stringify(mod.id)}, function(require, exports, module, __filename, __dirname, $RefreshReg$, $RefreshSig$) {
`;
      const footer = `
}, ${JSON.stringify(mod.deps)});
`;
      const startLine = currentLine + 1;
      const endLine = startLine + mod.lineCount - 1;
      lineTable.push({ id: mod.id, startLine, endLine });
      if (mod.rawMap) {
        sections.push({ offset: { line: startLine - 1, column: 0 }, map: mod.rawMap });
      }
      parts.push(header, mod.code, footer);
      currentLine += mod.lineCount + 2;
    }
    parts.push(`__vn_require(${JSON.stringify(entryId)});
`);
    parts.push(`//# sourceMappingURL=/index.bundle.map?platform=${this.options.platform}
`);
    const code = parts.join("");
    const map = JSON.stringify({ version: 3, file: "index.bundle", sections });
    const out = {
      code,
      map,
      moduleCount: this.modules.size,
      buildMs: performance.now() - t0,
      lineTable
    };
    this.lastBundle = out;
    return out;
  }
  async handleFileEvent(event, changedFile) {
    const t0 = performance.now();
    const abs = resolve(changedFile);
    const targets = /* @__PURE__ */ new Set();
    if (event === "change" && this.modules.has(abs)) targets.add(abs);
    if (event === "add" || event === "unlink") {
      this.resolveCtx.invalidateCaches();
      if (this.modules.has(abs)) targets.add(abs);
    }
    this.options.adapter.onFileEvent?.(event, abs, this.options, {
      hasModule: (id) => this.modules.has(id),
      invalidate: (id) => {
        targets.add(id);
      },
      moduleIds: () => this.modules.keys()
    });
    if (targets.size === 0) return null;
    const patches = [];
    for (const id of targets) {
      const fresh = await this.compileModule(id);
      this.modules.set(id, fresh);
      this.recordEdges(fresh);
      patches.push(fresh);
    }
    const newDeps = await this.ensureGraph(patches.flatMap((m) => Object.values(m.deps)));
    for (const dep of newDeps) patches.push(dep);
    const inverseDeps = {};
    const visited = /* @__PURE__ */ new Set();
    const walk = [...targets];
    while (walk.length > 0) {
      const cur = walk.pop();
      if (visited.has(cur)) continue;
      visited.add(cur);
      const parents = this.importers.get(cur);
      if (!parents || parents.size === 0) continue;
      inverseDeps[cur] = [...parents];
      for (const parent of parents) {
        if (!visited.has(parent)) walk.push(parent);
      }
    }
    return {
      modules: patches.map((m) => ({ id: m.id, code: m.code, deps: m.deps })),
      changedIds: [...targets],
      inverseDeps,
      changeId: `${this.options.platform}-${++this.patchSeq}`,
      elapsedMs: performance.now() - t0
    };
  }
  symbolicate(frames) {
    const table = this.lastBundle?.lineTable ?? [];
    return frames.map((frame) => {
      const line = frame.lineNumber ?? null;
      const col = frame.column ?? 0;
      const file = frame.file ?? null;
      if (line === null || !file) {
        return {
          file,
          lineNumber: line,
          column: frame.column ?? null,
          methodName: frame.methodName ?? null,
          collapse: false
        };
      }
      const directMod = this.modules.get(file);
      if (directMod?.map) {
        const orig = originalPositionFor(directMod.map, { line: Math.max(1, line - 1), column: Math.max(0, col) });
        if (orig.line !== null) {
          const mappedFile = orig.source ?? file;
          return {
            file: mappedFile,
            lineNumber: orig.line,
            column: orig.column ?? col,
            methodName: orig.name ?? frame.methodName ?? null,
            collapse: mappedFile.includes("/node_modules/")
          };
        }
      }
      let lo = 0;
      let hi = table.length - 1;
      while (lo <= hi) {
        const mid = lo + hi >> 1;
        const span = table[mid];
        if (!span) break;
        if (line < span.startLine) hi = mid - 1;
        else if (line > span.endLine) lo = mid + 1;
        else {
          const mod = this.modules.get(span.id);
          const localLine = line - span.startLine + 1;
          if (mod?.map) {
            const orig = originalPositionFor(mod.map, { line: localLine, column: Math.max(0, col) });
            if (orig.line !== null) {
              const mappedFile = orig.source ?? span.id;
              return {
                file: mappedFile,
                lineNumber: orig.line,
                column: orig.column ?? col,
                methodName: orig.name ?? frame.methodName ?? null,
                collapse: mappedFile.includes("/node_modules/")
              };
            }
          }
          return {
            file: span.id.startsWith("\0") ? span.id : relative(this.options.root, span.id),
            lineNumber: localLine,
            column: frame.column ?? null,
            methodName: frame.methodName ?? null,
            collapse: span.id.includes("/node_modules/")
          };
        }
      }
      return {
        file,
        lineNumber: line,
        column: frame.column ?? null,
        methodName: frame.methodName ?? null,
        collapse: false
      };
    });
  }
};

// src/core/dev-server.ts
var MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".mp4": "video/mp4",
  ".pdf": "application/pdf",
  ".json": "application/json",
  ".wasm": "application/wasm"
};
function requireChain(root) {
  const roots = [];
  const seen = /* @__PURE__ */ new Set();
  const addAnchor = (from, pkg) => {
    try {
      const target = from.resolve(pkg);
      if (seen.has(target)) return void 0;
      seen.add(target);
      const r = createRequire(target);
      roots.push(r);
      return r;
    } catch {
      return void 0;
    }
  };
  const appReq = createRequire(join(root, "package.json"));
  roots.push(appReq);
  const expoReq = addAnchor(appReq, "expo/package.json");
  if (expoReq) {
    const expoCliReq = addAnchor(expoReq, "@expo/cli/package.json");
    if (expoCliReq) addAnchor(expoCliReq, "@react-native/dev-middleware/package.json");
  }
  const rnReq = addAnchor(appReq, "react-native/package.json");
  if (rnReq) {
    const cliPluginReq = addAnchor(rnReq, "@react-native/community-cli-plugin/package.json");
    if (cliPluginReq) addAnchor(cliPluginReq, "@react-native/dev-middleware/package.json");
  }
  addAnchor(appReq, "@react-native/dev-middleware/package.json");
  roots.push(createRequire(import.meta.url));
  return roots;
}
function loadWebSocketServer(root) {
  for (const req of requireChain(root)) {
    try {
      const mod = req("ws");
      if (mod.WebSocketServer) return mod.WebSocketServer;
    } catch {
    }
  }
  throw new Error("vite-native: `ws` package is required for the HMR WebSocket server");
}
function loadDevMiddleware(root) {
  for (const req of requireChain(root)) {
    try {
      const mod = req("@react-native/dev-middleware");
      if (typeof mod.createDevMiddleware === "function") {
        return mod.createDevMiddleware;
      }
    } catch {
    }
  }
  return void 0;
}
async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks).toString("utf8");
}
function openFileInEditor(file, lineNumber) {
  const editor = process.env.REACT_EDITOR || process.env.VISUAL || process.env.EDITOR;
  if (!editor || !existsSync(file)) return;
  const target = lineNumber ? `${file}:${lineNumber}` : file;
  const args = /code|cursor|windsurf/i.test(editor) ? ["-g", target] : [target];
  try {
    const child = spawn(editor, args, { stdio: "ignore", detached: true });
    child.unref();
  } catch {
  }
}
function createNativeEnvironmentSetup(input, platforms, userConfig) {
  const root = resolve2(input.root ?? process.cwd());
  const hasUserAlias = Object.keys(userConfig.alias).length > 0;
  const optsByPlatform = /* @__PURE__ */ new Map();
  const ctxByPlatform = /* @__PURE__ */ new Map();
  const pluginsByPlatform = /* @__PURE__ */ new Map();
  const plugins = [];
  const environments = {};
  for (const platform of platforms) {
    const resolved = resolveNativeOptions({ ...input, root, platform, dev: true });
    optsByPlatform.set(platform, resolved);
    const { plugin: resolvePlugin, context: resolveCtx } = createNativeResolvePlugin(resolved, userConfig.alias);
    const { plugins: transformPlugins } = createNativeTransformPlugins(resolved);
    ctxByPlatform.set(platform, resolveCtx);
    pluginsByPlatform.set(platform, { resolve: resolvePlugin, transforms: transformPlugins });
    const extraExts = resolved.adapter.extensions?.(platform) ?? [];
    for (const p of [resolvePlugin, ...transformPlugins]) {
      plugins.push({
        ...p,
        applyToEnvironment(env) {
          return env.name === platform;
        }
      });
    }
    environments[platform] = {
      consumer: "server",
      resolve: {
        extensions: [...platformExtensions(platform, extraExts)],
        mainFields: ["react-native", "browser", "module", "main"],
        conditions: ["react-native", "import", "module", "default"],
        ...hasUserAlias ? { alias: userConfig.alias } : {}
      }
    };
  }
  return { optsByPlatform, ctxByPlatform, pluginsByPlatform, plugins, environments, define: userConfig.define };
}
function attachNativeDevProtocol(viteServer, setup, options) {
  const { root, port, platforms } = options;
  const bundlers = /* @__PURE__ */ new Map();
  const hmrClients = /* @__PURE__ */ new Map([
    ["android", /* @__PURE__ */ new Set()],
    ["ios", /* @__PURE__ */ new Set()]
  ]);
  const messageClients = /* @__PURE__ */ new Set();
  const WsServer = loadWebSocketServer(root);
  const hmrWss = new WsServer({ noServer: true });
  const messageWss = new WsServer({ noServer: true });
  let devMiddlewareFn;
  let devMiddlewareEndpoints = {};
  const enableDevMiddleware = options.devMiddleware ?? process.env.NODE_ENV !== "test";
  const createDevMiddleware = enableDevMiddleware ? loadDevMiddleware(root) : void 0;
  if (createDevMiddleware) {
    try {
      const dm = createDevMiddleware({ serverBaseUrl: `http://localhost:${port}` });
      devMiddlewareEndpoints = dm.websocketEndpoints ?? {};
      devMiddlewareFn = dm.middleware;
    } catch {
    }
  }
  const primaryPlatform = platforms[0] ?? "android";
  const adapterMiddleware = setup.optsByPlatform.get(primaryPlatform)?.adapter.configureDevMiddleware?.({
    root,
    port,
    platforms,
    entryFor: (p) => resolveMainModuleName(root, p, options.entryFile)
  });
  const getBundler = (platform) => {
    let bundler = bundlers.get(platform);
    if (!bundler) {
      const env = viteServer.environments[platform];
      const opts = setup.optsByPlatform.get(platform);
      const ctx = setup.ctxByPlatform.get(platform);
      if (!env || !opts || !ctx) {
        throw new Error(`vite-native: platform "${platform}" is not enabled on this dev server`);
      }
      bundler = new NativeDevBundler(opts, env, ctx, setup.define);
      bundlers.set(platform, bundler);
    }
    return bundler;
  };
  const broadcastHmr = (platform, payload) => {
    const json = JSON.stringify(payload);
    for (const ws of hmrClients.get(platform) ?? []) {
      if (ws.readyState === 1) {
        try {
          ws.send(json);
        } catch {
        }
      }
    }
  };
  const broadcastMessage = (method, params) => {
    const payload = { version: 2, method, ...params ? { params } : {} };
    const json = JSON.stringify(payload);
    for (const ws of messageClients) {
      if (ws.readyState === 1) {
        try {
          ws.send(json);
        } catch {
        }
      }
    }
  };
  let hmrChain = Promise.resolve();
  const onFileEvent = (event) => (filePath) => {
    if (bundlers.size === 0) return;
    hmrChain = hmrChain.then(async () => {
      for (const [platform, bundler] of bundlers) {
        try {
          const patch = await bundler.handleFileEvent(event, filePath);
          if (!patch) continue;
          broadcastHmr(platform, {
            type: "update",
            modules: patch.modules,
            changedIds: patch.changedIds,
            inverseDeps: patch.inverseDeps,
            changeId: patch.changeId,
            elapsedMs: Math.round(patch.elapsedMs)
          });
          console.log(
            `  [vite-native:${platform}] hmr ${patch.modules.length} module${patch.modules.length === 1 ? "" : "s"} (${Math.round(patch.elapsedMs)}ms)`
          );
        } catch (error) {
          const err = error;
          console.error(`  [vite-native:${platform}] compile error:
${err.message}`);
          broadcastHmr(platform, {
            type: "error",
            message: err.message,
            filename: err.loc?.file,
            line: err.loc?.line,
            column: err.loc?.column,
            frame: err.frame
          });
        }
      }
    });
  };
  const onChange = onFileEvent("change");
  const onAdd = onFileEvent("add");
  const onUnlink = onFileEvent("unlink");
  viteServer.watcher.on("change", onChange);
  viteServer.watcher.on("add", onAdd);
  viteServer.watcher.on("unlink", onUnlink);
  const handleUpgrade = (req, socket, head) => {
    const parsed = new URL(req.url ?? "/", `http://localhost:${port}`);
    if (parsed.pathname === "/__vite_native_hmr") {
      const platform = parsed.searchParams.get("platform") === "ios" ? "ios" : "android";
      hmrWss.handleUpgrade(req, socket, head, (ws) => {
        hmrClients.get(platform)?.add(ws);
        const hello = { type: "connected" };
        ws.send(JSON.stringify(hello));
        ws.on("message", (raw) => {
          const text = typeof raw === "string" ? raw : Buffer.isBuffer(raw) ? raw.toString("utf8") : "";
          const msg = parseHmrClientMessage(text);
          if (!msg) return;
          if (options.onDeviceLog) {
            options.onDeviceLog(platform, msg.level, msg.data);
          } else {
            const tag = msg.level.toUpperCase().slice(0, 3);
            console.log(` ${tag}  [${platform}] ${msg.data.join(" ")}`);
          }
        });
        ws.on("close", () => {
          hmrClients.get(platform)?.delete(ws);
        });
      });
      return true;
    }
    if (parsed.pathname === "/message") {
      messageWss.handleUpgrade(req, socket, head, (ws) => {
        messageClients.add(ws);
        ws.on("message", (raw) => {
          const text = typeof raw === "string" ? raw : Buffer.isBuffer(raw) ? raw.toString("utf8") : "";
          for (const peer of messageClients) {
            if (peer !== ws && peer.readyState === 1) {
              try {
                peer.send(text);
              } catch {
              }
            }
          }
        });
        ws.on("close", () => {
          messageClients.delete(ws);
        });
      });
      return true;
    }
    const endpoint = devMiddlewareEndpoints[parsed.pathname];
    if (endpoint) {
      endpoint.handleUpgrade(req, socket, head, (ws) => {
        endpoint.emit("connection", ws, req);
      });
      return true;
    }
    return false;
  };
  if (options.httpServer) {
    options.httpServer.on("upgrade", (req, socket, head) => {
      handleUpgrade(req, socket, head);
    });
  }
  const handleRequest = async (req, res, next) => {
    const parsed = new URL(req.url ?? "/", `http://localhost:${port}`);
    const pathname = parsed.pathname;
    if (devMiddlewareFn) {
      let passed = false;
      await new Promise((resolveStep) => {
        devMiddlewareFn(req, res, () => {
          passed = true;
          resolveStep();
        });
        res.once("finish", () => resolveStep());
      });
      if (!passed || res.writableEnded) return;
    }
    if (adapterMiddleware) {
      let passed = false;
      await adapterMiddleware(req, res, () => {
        passed = true;
      });
      if (!passed || res.writableEnded) return;
    }
    if (pathname === "/status") {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("packager-status:running");
      return;
    }
    if (pathname === "/reload") {
      for (const p of platforms) broadcastHmr(p, { type: "reload" });
      broadcastMessage("reload");
      res.statusCode = 200;
      res.end("OK");
      return;
    }
    if (pathname === "/open-stack-frame" && req.method === "POST") {
      const frame = parseOpenStackFrameRequest(await readBody(req));
      if (frame) openFileInEditor(resolve2(root, frame.file), frame.lineNumber);
      res.statusCode = 200;
      res.end("OK");
      return;
    }
    if (pathname === "/symbolicate" && req.method === "POST") {
      const body = parseSymbolicateRequest(await readBody(req));
      if (!body) {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: "Invalid /symbolicate payload" }));
        return;
      }
      const platform = parsed.searchParams.get("platform") === "ios" ? "ios" : bundlers.has("android") ? "android" : bundlers.has("ios") ? "ios" : "android";
      const bundler = bundlers.get(platform);
      const response = {
        stack: bundler ? bundler.symbolicate(body.stack) : body.stack.map((f) => ({
          file: f.file ?? null,
          lineNumber: f.lineNumber ?? null,
          column: f.column ?? null,
          methodName: f.methodName ?? null,
          collapse: false
        })),
        codeFrame: null
      };
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(response));
      return;
    }
    if (pathname.startsWith("/assets/") || pathname === "/assets" && parsed.searchParams.has("unstable_path")) {
      const platform = parsed.searchParams.get("platform") === "ios" ? "ios" : "android";
      const rawRel = pathname === "/assets" ? (parsed.searchParams.get("unstable_path") ?? "").replace(/^\/+/, "") : decodeURIComponent(pathname.slice("/assets/".length));
      const relPart = rawRel.split("/").map((seg) => seg === "_" ? ".." : seg).join("/");
      const candidate = resolve2(root, relPart);
      let fileToServe;
      const discovered = discoverAsset(candidate, root, platform);
      if (discovered) {
        const scaleMatch = /@(\d+(?:\.\d+)?)x(?:\.(?:android|ios|native))?\.[^.]+$/.exec(candidate);
        const wantedScale = scaleMatch ? Number(scaleMatch[1]) : 1;
        const firstScale = discovered.scales[0];
        fileToServe = discovered.filesByScale.get(wantedScale) ?? (firstScale !== void 0 ? discovered.filesByScale.get(firstScale) : void 0);
      } else if (existsSync(candidate)) {
        fileToServe = candidate;
      }
      if (fileToServe && existsSync(fileToServe)) {
        const ext = extname2(fileToServe).toLowerCase();
        res.statusCode = 200;
        res.setHeader("Content-Type", MIME_BY_EXT[ext] ?? "application/octet-stream");
        res.setHeader("Cache-Control", "no-cache");
        res.end(readFileSync2(fileToServe));
        return;
      }
      res.statusCode = 404;
      res.end(`Asset not found: ${pathname}`);
      return;
    }
    if (pathname.endsWith(".bundle") || pathname.endsWith(".map")) {
      const platform = parsed.searchParams.get("platform") === "ios" ? "ios" : "android";
      try {
        const bundler = getBundler(platform);
        const result = await bundler.buildBundle();
        res.statusCode = 200;
        res.setHeader("X-React-Native-Project-Root", root);
        if (pathname.endsWith(".map")) {
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(result.map);
        } else {
          res.setHeader("Content-Type", "application/javascript; charset=utf-8");
          res.end(result.code);
          console.log(
            `  [vite-native:${platform}] bundled ${result.moduleCount} modules in ${Math.round(result.buildMs)}ms`
          );
        }
      } catch (error) {
        const err = error;
        console.error(`  [vite-native:${platform}] bundle error:
${err.message}`);
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ type: "TransformError", message: err.message }));
      }
      return;
    }
    next();
  };
  return {
    reloadAll() {
      for (const p of platforms) broadcastHmr(p, { type: "reload" });
      broadcastMessage("reload");
    },
    openDevMenu() {
      broadcastMessage("devMenu");
    },
    bundlerFor: getBundler,
    handleRequest,
    handleUpgrade,
    close() {
      viteServer.watcher.off("change", onChange);
      viteServer.watcher.off("add", onAdd);
      viteServer.watcher.off("unlink", onUnlink);
      hmrWss.close();
      messageWss.close();
      for (const endpoint of Object.values(devMiddlewareEndpoints)) endpoint.close();
    }
  };
}
async function startNativeDevServer(input = {}) {
  const root = resolve2(input.root ?? process.cwd());
  const port = validatePort(input.port ?? 8081, "startNativeDevServer({ port })");
  const host = input.host ?? true;
  const platforms = input.platforms ?? ["android", "ios"];
  const userConfig = input.loadViteConfig === false ? { alias: {}, define: {} } : await loadUserViteNativeConfig(root, "serve");
  const mergedInput = mergeUserViteConfig({ ...input, root }, userConfig);
  const setup = createNativeEnvironmentSetup(mergedInput, platforms, userConfig);
  let protocol;
  const devProtocolPlugin = {
    name: "vite-native:dev-server",
    configureServer(server2) {
      protocol = attachNativeDevProtocol(server2, setup, {
        root,
        port,
        platforms,
        httpServer: server2.httpServer,
        onDeviceLog: input.onDeviceLog,
        devMiddleware: input.devMiddleware,
        entryFile: mergedInput.entryFile
      });
      server2.middlewares.use((req, res, next) => {
        void protocol.handleRequest(req, res, next);
      });
    }
  };
  const server = await withViteSafeErrorCapture(async () => {
    const loaded = await loadVite(root);
    return loaded.createServer({
      root,
      configFile: false,
      logLevel: "warn",
      resolve: { tsconfigPaths: true },
      server: {
        port,
        strictPort: true,
        host,
        hmr: false,
        watch: {
          ignored: ["**/.vite-native/**", "**/android/build/**", "**/ios/build/**", "**/ios/Pods/**"]
        }
      },
      environments: setup.environments,
      plugins: [...setup.plugins, devProtocolPlugin]
    });
  });
  await server.listen();
  const address = server.httpServer?.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  return {
    server,
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
    reloadAll() {
      protocol?.reloadAll();
    },
    openDevMenu() {
      protocol?.openDevMenu();
    },
    bundlerFor(platform) {
      if (!protocol) throw new Error("vite-native: dev server is not initialized");
      return protocol.bundlerFor(platform);
    },
    async close() {
      protocol?.close();
      await server.close();
    }
  };
}

export {
  createNativeEnvironmentSetup,
  attachNativeDevProtocol,
  startNativeDevServer
};
