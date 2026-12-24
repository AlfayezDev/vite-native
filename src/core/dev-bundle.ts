import { readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, relative, resolve } from "node:path";
import remapping, { type SourceMapInput } from "@jridgewell/remapping";
import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";
import { transform as esbuildTransform, type Loader } from "esbuild";
import type { DevEnvironment } from "vite";
import type { HmrPatchModule, SymbolicateInputFrame, SymbolicateOutputFrame } from "../types/protocol.ts";
import type { ResolvedNativeOptions } from "./adapter.ts";
import { type DiscoveredAsset, discoverAsset } from "./assets.ts";
import { type CachedDevModuleEntry, DevModuleDiskCache, hashContent } from "./dev-cache.ts";
import { matchesHookFilter } from "./hook-filter.ts";
import { applyMetroExports, METRO_EXPORTS_RUNTIME, readModuleSyntax } from "./module-interop.ts";
import { buildNativeDefines } from "./options.ts";
import { type AstNode, parseAstSync, readStringLiteral, walkAst } from "./oxc.ts";
import {
  type NativeResolverContext,
  stripScriptQuery,
  VIRTUAL_ASSET_PREFIX,
  VIRTUAL_EMPTY,
  VIRTUAL_ENTRY,
} from "./resolve.ts";
import { expectsJavaScript, isUserNativePlugin, isWebOnlyPlugin, toJavaScript } from "./user-plugins.ts";

export { VIRTUAL_EMPTY };

const VIRTUAL_OPTIONAL_PREFIX = "\0vite-native:optional:";

export const HMR_PATH = "/__vite_native_hmr";
const MAX_PATCHED_MODULES = 500;
const SOURCE_FILE_RE = /\.(?:[cm]?[jt]sx?|json)$/;

export type CompiledDevModule = {
  id: string;
  code: string;
  deps: Record<string, string>;
  map: TraceMap | null;
  rawMap: SourceMapInput | null;
  lineCount: number;
};

export type DevBundleOutput = {
  code: string;
  map: string;
  moduleCount: number;
  buildMs: number;
  lineTable: Array<{ mod: CompiledDevModule; startLine: number; endLine: number }>;
};

export type HmrPatchResult = {
  modules: HmrPatchModule[];
  changedIds: string[];
  inverseDeps: Record<string, string[]>;
  changeId: string;
  elapsedMs: number;
};

const REGEX_PREV_KEYWORDS = new Set([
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
  "await",
]);

function isIdentCharCode(c: number): boolean {
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;
}

export function extractStaticRequires(code: string): string[] {
  const found = new Set<string>();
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
      const isIdentPrev = isIdentCharCode(prev) || (prev === 46 && !isSpread);
      const after = i + 7;
      const next = after < len ? code.charCodeAt(after) : 0;
      if (!isIdentPrev && !isIdentCharCode(next)) {
        let j = after;
        while (
          j < len &&
          (code.charCodeAt(j) === 32 ||
            code.charCodeAt(j) === 9 ||
            code.charCodeAt(j) === 10 ||
            code.charCodeAt(j) === 13)
        )
          j++;
        if (code.charCodeAt(j) === 40) {
          j++;
          while (
            j < len &&
            (code.charCodeAt(j) === 32 ||
              code.charCodeAt(j) === 9 ||
              code.charCodeAt(j) === 10 ||
              code.charCodeAt(j) === 13)
          )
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
              while (
                j < len &&
                (code.charCodeAt(j) === 32 ||
                  code.charCodeAt(j) === 9 ||
                  code.charCodeAt(j) === 10 ||
                  code.charCodeAt(j) === 13)
              )
                j++;
              if (code.charCodeAt(j) === 41 && rawSpec.length > 0) {
                let spec = rawSpec;
                if (rawSpec.includes("\\")) {
                  try {
                    spec = JSON.parse(
                      `"${rawSpec.replace(/\\0(?![0-7])/g, "\\u0000").replace(/"/g, '\\"')}"`,
                    ) as string;
                  } catch {
                    /* keep raw */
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

/**
 * Rewrites static ES dynamic `import("...")` expressions into Hermes-compatible `Promise.resolve().then(...)`
 * backed by `require("...")` so Hermes never throws `SyntaxError: Invalid expression encountered` in dev
 * and `extractStaticRequires` automatically pulls dynamically imported modules into the dev graph.
 */
export function rewriteDynamicImportsForHermes(code: string, filename: string, projectRoot?: string): string {
  if (!code.includes("import(") && !/\bimport\s*\(/.test(code)) return code;
  const parsed = parseAstSync(code, filename, {
    sourceType: "unambiguous",
    allowReturnOutsideFunction: true,
    projectRoot,
  });
  if (!parsed) return code;

  const replacements: Array<{ start: number; end: number; text: string }> = [];
  walkAst(parsed.program, (node) => {
    if (node.type !== "ImportExpression" || node.start == null || node.end == null) return undefined;
    const spec = readStringLiteral(node.source as AstNode | undefined);
    if (!spec) return undefined;
    replacements.push({
      start: node.start,
      end: node.end,
      text: `Promise.resolve().then(function(){var __m=require(${JSON.stringify(spec)});return __m&&__m.__esModule?__m:Object.assign({},__m,{default:__m});})`,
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

/**
 * Collects string-literal `require("...")` specifiers that appear inside a `try { ... }` block
 * so dev bundling emits a runtime-throwing optional module stub (matching Metro & Rolldown)
 * instead of failing the whole bundle when an optional peer is absent.
 */
export function findTryGuardedRequires(code: string, filename: string, projectRoot?: string): Set<string> {
  const guarded = new Set<string>();
  if (!code.includes("try")) return guarded;
  const parsed = parseAstSync(code, filename, {
    sourceType: "unambiguous",
    allowReturnOutsideFunction: true,
    projectRoot,
  });
  if (!parsed) return guarded;
  walkAst(parsed.program, (node) => {
    if (node.type !== "TryStatement") return undefined;
    const block = node.block as AstNode | undefined;
    if (!block) return undefined;
    walkAst(block, (inner) => {
      if (inner.type !== "CallExpression") return undefined;
      const callee = inner.callee as AstNode | undefined;
      const args = Array.isArray(inner.arguments) ? (inner.arguments as AstNode[]) : [];
      if (callee?.type === "Identifier" && callee.name === "require" && args.length === 1) {
        const spec = readStringLiteral(args[0]);
        if (spec) guarded.add(spec);
      }
      return undefined;
    });
    return undefined;
  });
  return guarded;
}

/**
 * Hermes dev module registry + React Fast Refresh boundary runtime (zero `metro-runtime`).
 * Supports both React Fast Refresh (`globalThis.__ReactRefresh`) and `import.meta.hot.accept`/`dispose`.
 */
export function devRuntimePrelude(dev: boolean, entryId: string, useReactFastRefresh: boolean): string {
  const nodeEnv = dev ? "development" : "production";
  return `var __BUNDLE_START_TIME__ = globalThis.nativePerformanceNow ? globalThis.nativePerformanceNow() : Date.now();
var __DEV__ = ${dev ? "true" : "false"};
var global = globalThis;
var process = globalThis.process || (globalThis.process = {});
process.env = process.env || {};
process.env.NODE_ENV = process.env.NODE_ENV || "${nodeEnv}";
if (!globalThis.__ExpoImportMetaRegistry) globalThis.__ExpoImportMetaRegistry = { url: "" };
${METRO_EXPORTS_RUNTIME}(function () {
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
      var factory = entry.factory;
      // Called without an object, so that \`this\` is the global one, as in Metro.
      factory(localRequire, mod.exports, mod, id, dir, reg, sig);
    } catch (err) {
      delete cache[id];
      throw err;
    }
    registerExportsForRefresh(Refresh, mod.exports, id);
    return mod.exports;
  }

  function evalFactory(id, code, url) {
    var wrapped = "(function(require, exports, module, __filename, __dirname, $RefreshReg$, $RefreshSig$) {\\n" + code + "\\n})";
    if (url) wrapped += "\\n//# sourceMappingURL=" + url.replace("?", ".map?") + "\\n//# sourceURL=" + url;
    if (typeof globalThis.globalEvalWithSourceUrl === "function") {
      return globalThis.globalEvalWithSourceUrl(wrapped, url || id);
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
      registry[p.id] = { factory: evalFactory(p.id, p.code, p.url), deps: p.deps || {} };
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
      if (stack[id]) {
        if (!USE_FAST_REFRESH) return;
        throw CYCLE;
      }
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
    if (!USE_FAST_REFRESH) {
      // Without components to update in place, the accepting modules run again and load the others when they need them.
      var accepting = [];
      for (var o = 0; o < order.length; o++) {
        if (acceptCallbacks[order[o]]) accepting.push([order[o], acceptCallbacks[order[o]]]);
        runDisposes(order[o]);
        delete cache[order[o]];
      }
      for (var ac = 0; ac < accepting.length; ac++) {
        var accepted = load(accepting[ac][0]);
        if (typeof accepting[ac][1] === "function") accepting[ac][1](accepted);
      }
      return true;
    }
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

function esbuildLoaderFor(id: string): Loader {
  const ext = extname(id).toLowerCase();
  if (ext === ".ts" || ext === ".mts" || ext === ".cts") return "ts";
  if (ext === ".tsx") return "tsx";
  if (ext === ".jsx" || ext === ".js" || ext === ".mjs" || ext === ".cjs") return "jsx";
  return "js";
}

const NUMBERED_FUNCTION_RE =
  /\b(?:function\*?|class)\s+([\w$]*(?:\d|_default))(?![\w$])|(?<![.\w$])([\w$]*(?:\d|_default))\s*=\s*(?=async\b|function\b|class\b|\(|[\w$]+\s*=>)/g;

/** Whether esbuild renamed a function or class, such as `inspect` to `inspect2` when an outer scope has that name too. */
export function hasRenamedFunction(output: string, source: string): boolean {
  for (const [, declared, assigned] of output.matchAll(NUMBERED_FUNCTION_RE)) {
    const name = (declared ?? assigned)!.replaceAll("$", "\\$");
    if (!new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(source)) return true;
  }
  return false;
}

function countLines(text: string): number {
  let count = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return count;
}

const BUILTIN_VIRTUAL_LOAD_PLUGINS = new Set(["vite-native:resolve", "vite-native:react-native-adapter"]);
const TRY_BLOCK_RE = /\btry\s*\{/;
const VIRTUAL_CONTEXT_SPEC_PREFIX = "virtual:vite-native/context/";

function isNodeModulePath(id: string): boolean {
  return id.includes("/node_modules/") || id.includes("\\node_modules\\");
}

function isPluginActiveForNativeEnv(
  plugin: { name: string; applyToEnvironment?: unknown },
  env: DevEnvironment,
): boolean {
  if (isWebOnlyPlugin(plugin.name)) return false;
  if (typeof plugin.applyToEnvironment === "function") {
    try {
      const applied = (plugin.applyToEnvironment as (e: unknown) => unknown)(env);
      if (applied === false) return false;
    } catch {
      /* treat throwing applyToEnvironment as inactive for this env */
      return false;
    }
  }
  return true;
}

export class NativeDevBundler {
  readonly options: ResolvedNativeOptions;
  readonly diskCache: DevModuleDiskCache;
  private readonly env: DevEnvironment;
  private readonly resolveCtx: NativeResolverContext;
  private readonly modules = new Map<string, CompiledDevModule>();
  private readonly importers = new Map<string, Set<string>>();
  private lastBundle: DevBundleOutput | null = null;
  private lastEntryId: string | null = null;
  private bundleDirty = true;
  private inFlightBuild: Promise<DevBundleOutput> | null = null;
  private readonly define: Record<string, string>;
  private readonly activePlugins: readonly (typeof this.env.config.plugins)[number][];
  private readonly hasCustomFileLoadPlugins: boolean;
  private readonly hasUserResolvers: boolean;
  private patchSeq = 0;

  constructor(
    options: ResolvedNativeOptions,
    env: DevEnvironment,
    resolveCtx: NativeResolverContext,
    extraDefine: Record<string, string> = {},
    alias: Readonly<Record<string, string>> = {},
    configFiles: readonly string[] = [],
  ) {
    this.options = options;
    this.env = env;
    this.resolveCtx = resolveCtx;
    this.define = {
      ...buildNativeDefines(options, extraDefine),
      "import.meta.hot": "module.hot",
    };
    this.activePlugins = env.config.plugins.filter((p) => isPluginActiveForNativeEnv(p, env));
    this.hasCustomFileLoadPlugins = this.activePlugins.some(
      (p) => Boolean(p.load) && !BUILTIN_VIRTUAL_LOAD_PLUGINS.has(p.name),
    );
    this.hasUserResolvers = this.activePlugins.some((p) => Boolean(p.resolveId) && isUserNativePlugin(p));
    this.diskCache = new DevModuleDiskCache({
      options,
      define: this.define,
      alias,
      pluginNames: this.activePlugins.map((p) => p.name).sort(),
      configFiles: [...configFiles, ...env.config.configFileDependencies],
    });
  }

  get assets(): Map<string, DiscoveredAsset> {
    return this.resolveCtx.assets;
  }

  flushCache(): void {
    this.diskCache.flushSync();
  }

  private async resolveDep(
    spec: string,
    importer: string,
    { optional = false, required = false }: { optional?: boolean; required?: boolean },
  ): Promise<string> {
    const request = { kind: required ? ("require-call" as const) : ("import-statement" as const) };
    // Resolve `react-native` & `react-native/*` through `vite-native`'s own resolver first so a shared
    // web `resolve.alias: { "react-native": "react-native-web" }` in `vite.config.ts` never hijacks native.
    if (spec === "react-native" || spec.startsWith("react-native/")) {
      if (this.hasUserResolvers) {
        const viaPlugins = await this.env.pluginContainer.resolveId(spec, importer, request);
        if (viaPlugins && !viaPlugins.external && !/[\\/]react-native-web[\\/]/.test(viaPlugins.id)) {
          return stripScriptQuery(viaPlugins.id);
        }
      }
      const nativeResolver = this.activePlugins.find(
        (p) => p.name === "vite-native:resolve" || p.name === `vite-native:env-resolve:${this.options.platform}`,
      );
      const hook = nativeResolver?.resolveId;
      if (hook) {
        const handler = typeof hook === "function" ? hook : hook.handler;
        const direct = await (handler as (s: string, i?: string) => unknown).call(
          this.createHookContext(importer),
          spec,
          importer,
        );
        const directId =
          typeof direct === "string"
            ? direct
            : direct &&
                typeof direct === "object" &&
                "id" in direct &&
                typeof (direct as { id: unknown }).id === "string"
              ? (direct as { id: string }).id
              : null;
        if (directId) return stripScriptQuery(directId);
      }
    }
    const resolved = await this.env.pluginContainer.resolveId(spec, importer, request);
    if (!resolved) {
      if (optional) return `${VIRTUAL_OPTIONAL_PREFIX}${spec}`;
      throw new Error(`[vite-native] Could not resolve ${JSON.stringify(spec)} from ${importer}`);
    }
    const clean = stripScriptQuery(resolved.id);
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

  private extractHookCode(out: unknown): string | null {
    if (typeof out === "string") return out;
    if (out && typeof out === "object" && "code" in out && typeof (out as { code: unknown }).code === "string") {
      return (out as { code: string }).code;
    }
    return null;
  }

  private createHookContext(currentId: string): Record<string, unknown> {
    const pluginContainer = this.env.pluginContainer;
    return {
      environment: this.env,
      meta: { ...pluginContainer.minimalContext.meta, watchMode: true },
      resolve: (spec: string, importer?: string) => pluginContainer.resolveId(spec, importer ?? currentId),
      addWatchFile: (file: string) => {
        const abs = resolve(this.options.root, file);
        this.watchedBy.set(abs, (this.watchedBy.get(abs) ?? new Set()).add(currentId));
        this.watchers.add(currentId);
      },
      warn: (msg: string | { message?: string }) => {
        console.warn(`[vite-native:${this.options.platform}]`, typeof msg === "string" ? msg : (msg.message ?? msg));
      },
      error: (err: string | Error, position?: number | { line: number; column: number }): never => {
        const error = typeof err === "string" ? new Error(err) : err;
        throw typeof position === "object" ? Object.assign(error, { loc: position }) : error;
      },
    };
  }

  /** Runs a hook of a plugin. Its errors say which file they are about, as in Rollup. */
  private async callHook(handler: unknown, context: object, id: string, ...args: string[]): Promise<unknown> {
    try {
      return await (handler as (...args: string[]) => unknown).apply(context, args);
    } catch (error) {
      if (error instanceof Error) (error as { id?: string }).id ??= id;
      throw error;
    }
  }

  private async runPluginLoad(id: string): Promise<string | null> {
    const ctx = this.createHookContext(id);
    for (const plugin of this.activePlugins) {
      const hook = plugin.load;
      if (!hook) continue;
      const filter = typeof hook === "function" ? undefined : hook.filter;
      if (!matchesHookFilter({ id: filter?.id }, id)) continue;
      const handler = typeof hook === "function" ? hook : hook.handler;
      const code = this.extractHookCode(await this.callHook(handler, ctx, id, id));
      if (code !== null) return code;
    }
    if (id.startsWith("\0")) {
      return this.extractHookCode(await this.env.pluginContainer.load(id));
    }
    return null;
  }

  private async runPluginTransform(rawCode: string, id: string): Promise<{ code: string; map: SourceMapInput | null }> {
    let code = rawCode;
    const maps: SourceMapInput[] = [];
    const ctx = this.createHookContext(id);
    let isJavaScript = false;
    for (const plugin of this.activePlugins) {
      const hook = plugin.transform;
      if (!hook) continue;
      const handler = typeof hook === "function" ? hook : hook.handler;
      const filter = typeof hook === "function" ? undefined : hook.filter;
      if (!matchesHookFilter(filter, id, code)) continue;
      if (!isJavaScript && expectsJavaScript(plugin)) {
        isJavaScript = true;
        const js = await toJavaScript(code, id);
        if (js) {
          code = js.code;
          maps.push(js.map);
        }
      }
      const out = await this.callHook(handler, ctx, id, code, id);
      if (typeof out === "string") {
        code = out;
      } else if (
        out &&
        typeof out === "object" &&
        "code" in out &&
        typeof (out as { code: unknown }).code === "string"
      ) {
        code = (out as { code: string }).code;
        if ("map" in out && (out as { map?: SourceMapInput | null }).map) {
          maps.push((out as { map: SourceMapInput }).map);
        }
      }
    }
    const composed =
      maps.length === 0
        ? null
        : maps.length === 1
          ? (maps[0] ?? null)
          : (remapping(maps.slice().reverse(), () => null) as SourceMapInput);
    return { code, map: composed };
  }

  private readonly verifiedTargets = new Set<string>();
  /** Files registered with `this.addWatchFile()` -> the modules built from them. */
  private readonly watchedBy = new Map<string, Set<string>>();
  /** Modules built from more than their own file, which is all that the disk cache compares. */
  private readonly watchers = new Set<string>();

  /** Re-reads the images and fonts stored next to `abs`, and returns the modules to rebuild. */
  private refreshAssets(abs: string): string[] {
    const rebuild: string[] = [];
    for (const [path, asset] of this.assets) {
      if (dirname(path) !== dirname(abs)) continue;
      const id = `${VIRTUAL_ASSET_PREFIX}${path}`;
      const fresh = discoverAsset(path, this.options.root, this.options.platform);
      if (!fresh) {
        this.assets.delete(path);
        this.modules.delete(id);
        rebuild.push(...(this.importers.get(id) ?? []));
      } else if (String([fresh.files, fresh.fileHashes]) !== String([asset.files, asset.fileHashes])) {
        this.assets.set(path, fresh);
        if (this.modules.has(id)) rebuild.push(id);
      }
    }
    return rebuild;
  }

  private isCachedTargetValid(importer: string, spec: string, target: string): boolean {
    if (target.startsWith("\0")) return false;
    if (!isNodeModulePath(target)) {
      const targetDir = dirname(target);
      if (!this.diskCache.isDirUnchanged(targetDir)) return false;
      if (basename(target).startsWith("index.") && !this.diskCache.isDirUnchanged(dirname(targetDir))) return false;
      if (spec.startsWith(".") && !this.diskCache.isDirUnchanged(dirname(importer))) return false;
    }
    if (this.verifiedTargets.has(target)) return true;
    try {
      statSync(target);
      this.verifiedTargets.add(target);
      return true;
    } catch {
      return false;
    }
  }

  private recordResolvedDirs(importer: string, target: string): void {
    if (!isNodeModulePath(target)) {
      const targetDir = dirname(target);
      this.diskCache.recordDir(targetDir);
      if (basename(target).startsWith("index.")) this.diskCache.recordDir(dirname(targetDir));
    }
    if (!isNodeModulePath(importer)) {
      this.diskCache.recordDir(dirname(importer));
    }
  }

  private async resolveDepsFromCache(id: string, cached: CachedDevModuleEntry): Promise<Record<string, string>> {
    const deps: Record<string, string> = {};
    if (cached.specs.length === 0) return deps;
    const optional = new Set(cached.optionalSpecs);
    const required = new Set(cached.requiredSpecs);
    const resolved = new Map<string, string>();
    const toResolve: string[] = [];

    for (const spec of cached.specs) {
      const target = cached.resolvedDeps?.[spec];
      if (target && this.isCachedTargetValid(id, spec, target)) {
        resolved.set(spec, target);
      } else {
        toResolve.push(spec);
      }
    }

    if (toResolve.length > 0) {
      const resolvedList = await Promise.all(
        toResolve.map(async (spec) => {
          const target = await this.resolveDep(spec, id, {
            optional: optional.has(spec),
            required: required.has(spec),
          });
          return [spec, target] as const;
        }),
      );
      for (const [spec, target] of resolvedList) {
        resolved.set(spec, target);
        if (!target.startsWith("\0")) {
          if (!cached.resolvedDeps) cached.resolvedDeps = {};
          if (cached.resolvedDeps[spec] !== target) {
            cached.resolvedDeps[spec] = target;
            this.recordResolvedDirs(id, target);
          }
        }
      }
    }

    for (const spec of cached.specs) {
      const target = resolved.get(spec);
      if (target) deps[spec] = target;
    }
    return deps;
  }

  private async compileModule(id: string): Promise<CompiledDevModule> {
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
        lineCount: 1,
      };
    }
    if (id.endsWith(".json") && !id.startsWith("\0")) {
      const json = readFileSync(id, "utf8");
      const code = `module.exports = ${json.trim()};`;
      return { id, code, deps: {}, map: null, rawMap: null, lineCount: countLines(code) };
    }

    const isVirtual = id.startsWith("\0");
    const isNodeModule = !isVirtual && isNodeModulePath(id);
    let st: { mtimeMs: number; size: number } | null = null;
    if (!isVirtual && this.diskCache.enabled) {
      try {
        const s = statSync(id);
        st = { mtimeMs: s.mtimeMs, size: s.size };
      } catch {
        st = null;
      }
      if (st && !this.hasCustomFileLoadPlugins) {
        const cached = this.diskCache.getByStat(id, st.mtimeMs, st.size);
        if (cached) {
          const deps = await this.resolveDepsFromCache(id, cached);
          return {
            id,
            code: cached.code,
            deps,
            map: null,
            rawMap: null,
            lineCount: cached.lineCount,
          };
        }
      }
    }

    const rawCode = (await this.runPluginLoad(id)) ?? readFileSync(id, "utf8");
    let rawHash = "";
    if (!isVirtual && this.diskCache.enabled) {
      rawHash = hashContent(rawCode);
      const cached = this.diskCache.getByHash(id, rawHash, st?.mtimeMs ?? 0, st?.size ?? rawCode.length);
      if (cached) {
        const deps = await this.resolveDepsFromCache(id, cached);
        return {
          id,
          code: cached.code,
          deps,
          map: null,
          rawMap: null,
          lineCount: cached.lineCount,
        };
      }
    }

    const { code: transformedCode, map: transformMap } = await this.runPluginTransform(rawCode, id);

    const loader = isVirtual ? (id.endsWith(".ts") ? "ts" : "js") : esbuildLoaderFor(id);
    const { isStrict: strict, imports, exports } = readModuleSyntax(transformedCode, id, this.options);
    const esbuildOptions = {
      loader,
      format: "cjs",
      target: "es2022",
      jsx: "automatic",
      sourcemap: "external",
      sourcesContent: !isNodeModule,
      sourcefile: id,
      // esbuild would make a top-level `this` mean `exports`. In Metro it is the global object, or nothing if strict.
      define: { ...this.define, this: strict ? "undefined" : "globalThis" },
    } as const;
    // Keeping names takes a call for every function when the app starts, and most files need none.
    let cjs = await esbuildTransform(transformedCode, esbuildOptions);
    if (hasRenamedFunction(cjs.code, transformedCode)) {
      cjs = await esbuildTransform(transformedCode, { ...esbuildOptions, keepNames: true });
    }

    const compiled = rewriteDynamicImportsForHermes(applyMetroExports(cjs.code, exports), id, this.options.root);
    const cjsCode = strict ? `"use strict";\n${compiled}` : compiled;

    let rawMap: SourceMapInput | null = null;
    if (transformMap && cjs.map) {
      rawMap = remapping([cjs.map, transformMap], () => null) as SourceMapInput;
    } else if (cjs.map) {
      rawMap = JSON.parse(cjs.map) as SourceMapInput;
    }
    // Babel records only the file name, which debuggers cannot tell apart from other `index.js` files.
    if (rawMap && typeof rawMap === "object" && "sources" in rawMap && rawMap.sources.length === 1) {
      rawMap.sources = [id];
    }
    if (strict && rawMap && typeof rawMap === "object" && "mappings" in rawMap) {
      rawMap = { ...rawMap, mappings: `;${rawMap.mappings as string}` } as SourceMapInput;
    }

    const specs = extractStaticRequires(cjsCode);
    const optionalSpecs =
      specs.length > 0 && TRY_BLOCK_RE.test(cjsCode) ? findTryGuardedRequires(cjsCode, id, this.options.root) : null;
    const deps: Record<string, string> = {};
    const resolvedList = await Promise.all(
      specs.map(async (spec) => {
        const target = await this.resolveDep(spec, id, {
          optional: optionalSpecs?.has(spec),
          required: !imports.has(spec),
        });
        return [spec, target] as const;
      }),
    );
    for (const [spec, target] of resolvedList) deps[spec] = target;

    const lineCount = countLines(cjsCode);

    if (
      !isVirtual &&
      this.diskCache.enabled &&
      st &&
      !this.watchers.has(id) &&
      !specs.some((spec) => spec.startsWith(VIRTUAL_CONTEXT_SPEC_PREFIX))
    ) {
      let resolvedDeps: Record<string, string> | undefined;
      if (specs.length > 0) {
        const cachedDeps: Record<string, string> = {};
        let hasAny = false;
        for (const [spec, target] of resolvedList) {
          if (!target.startsWith("\0")) {
            cachedDeps[spec] = target;
            this.verifiedTargets.add(target);
            this.recordResolvedDirs(id, target);
            hasAny = true;
          }
        }
        if (hasAny) resolvedDeps = cachedDeps;
      }
      this.diskCache.set(
        id,
        {
          mtimeMs: st.mtimeMs,
          size: st.size,
          hash: rawHash || hashContent(rawCode),
          code: cjsCode,
          lineCount,
          specs,
          optionalSpecs: optionalSpecs ? [...optionalSpecs] : [],
          requiredSpecs: specs.filter((spec) => !imports.has(spec)),
          ...(resolvedDeps ? { resolvedDeps } : {}),
        },
        rawMap,
      );
    }

    return {
      id,
      code: cjsCode,
      deps,
      map: null,
      rawMap,
      lineCount,
    };
  }

  private getRawMap(mod: CompiledDevModule): SourceMapInput | null {
    if (mod.rawMap) return mod.rawMap;
    if (mod.id.startsWith("\0")) return null;
    const loaded = this.diskCache.getRawMap(mod.id);
    if (loaded) mod.rawMap = loaded;
    return loaded;
  }

  private getTraceMap(mod: CompiledDevModule): TraceMap | null {
    if (mod.map) return mod.map;
    const raw = this.getRawMap(mod);
    if (!raw) return null;
    mod.map = new TraceMap(raw);
    return mod.map;
  }

  private unrecordEdges(mod: CompiledDevModule): void {
    for (const target of Object.values(mod.deps)) {
      const set = this.importers.get(target);
      if (!set) continue;
      set.delete(mod.id);
      if (set.size === 0) this.importers.delete(target);
    }
  }

  private recordEdges(mod: CompiledDevModule): void {
    for (const target of Object.values(mod.deps)) {
      let set = this.importers.get(target);
      if (!set) {
        set = new Set();
        this.importers.set(target, set);
      }
      set.add(mod.id);
    }
  }

  /** Compiles everything that `roots` need, and adds the new modules to `compiled`, also when one of them fails. */
  private async ensureGraph(roots: readonly string[], compiled: CompiledDevModule[] = []): Promise<void> {
    const found = new Map<string, CompiledDevModule>();
    const started = new Set<string>();
    let hasFailed = false;
    const visit = async (id: string): Promise<void> => {
      if (hasFailed || started.has(id)) return;
      started.add(id);
      const mod = this.modules.get(id) ?? (await this.compileModule(id));
      found.set(id, mod);
      await Promise.all(Object.values(mod.deps).map(visit));
    };

    try {
      await Promise.all(roots.map(visit));
    } finally {
      hasFailed = true;
      // Compiling ends in any order, but the bundle has to come out the same every time.
      const ordered = new Set(roots);
      for (const id of ordered) {
        const mod = found.get(id);
        if (!mod) continue;
        if (this.modules.get(id) !== mod) {
          this.modules.set(id, mod);
          this.recordEdges(mod);
          compiled.push(mod);
        }
        for (const dep of Object.values(mod.deps)) ordered.add(dep);
      }
    }
  }

  /**
   * Modules whose file changed since they last compiled. A failed compile keeps them here, so a reload reports
   * the error instead of running the old code, and the next file event tries them again.
   */
  private readonly stale = new Set<string>();

  /** Whether the last update failed. */
  private showsError = false;

  private async compileStale(): Promise<CompiledDevModule[]> {
    const compiled: CompiledDevModule[] = [];
    try {
      // Newest first: that edit may have removed the import of an older broken module.
      for (const id of [...this.stale].reverse()) {
        const prev = this.modules.get(id);
        if (!this.importers.has(id) && id !== this.lastEntryId) {
          if (prev) this.unrecordEdges(prev);
          this.modules.delete(id);
          this.stale.delete(id);
          continue;
        }
        const fresh = await this.compileModule(id);
        if (prev) this.unrecordEdges(prev);
        this.modules.set(id, fresh);
        this.recordEdges(fresh);
        this.stale.delete(id);
        // Adapters recompile virtual modules after any edit that might change them. After an error, the app waits for an update.
        if (!prev || !id.startsWith("\0") || this.showsError || prev.code !== fresh.code) compiled.push(fresh);
      }
      this.showsError = false;
      return compiled;
    } catch (error) {
      for (const mod of compiled) this.stale.add(mod.id);
      this.showsError = true;
      throw error;
    }
  }

  async buildBundle(entryOverride?: string): Promise<DevBundleOutput> {
    const t0 = performance.now();
    const entryId = entryOverride ? resolve(this.options.root, entryOverride) : VIRTUAL_ENTRY;
    if (!this.bundleDirty && this.lastBundle && this.lastEntryId === entryId) {
      const cached = this.lastBundle;
      return {
        code: cached.code,
        get map() {
          return cached.map;
        },
        moduleCount: cached.moduleCount,
        buildMs: performance.now() - t0,
        lineTable: cached.lineTable,
      };
    }

    if (this.inFlightBuild && this.lastEntryId === entryId) {
      return this.inFlightBuild;
    }

    const buildPromise = (async (): Promise<DevBundleOutput> => {
      await this.compileStale();
      await this.ensureGraph([entryId]);

      const useFastRefresh = this.options.adapter.useReactFastRefresh?.(this.options) ?? false;
      const prelude = devRuntimePrelude(this.options.dev, entryId, useFastRefresh);
      const parts: string[] = [prelude];
      const lineTable: DevBundleOutput["lineTable"] = [];
      let currentLine = countLines(prelude);

      for (const mod of this.modules.values()) {
        const header = `__vn_define(${JSON.stringify(mod.id)}, function(require, exports, module, __filename, __dirname, $RefreshReg$, $RefreshSig$) {\n`;
        const footer = `\n}, ${JSON.stringify(mod.deps)});\n`;
        const startLine = currentLine + 1;
        const endLine = startLine + mod.lineCount - 1;
        lineTable.push({ mod, startLine, endLine });
        parts.push(header, mod.code, footer);
        currentLine += mod.lineCount + 2;
      }

      parts.push(`__vn_require(${JSON.stringify(entryId)});\n`);
      parts.push(`//# sourceMappingURL=/index.bundle.map?platform=${this.options.platform}\n`);
      const code = parts.join("");
      let serializedMap: string | null = null;
      const getRawMap = (mod: CompiledDevModule) => this.getRawMap(mod);
      const out: DevBundleOutput = {
        code,
        get map(): string {
          if (serializedMap === null) {
            const sections: Array<{ offset: { line: number; column: number }; map: SourceMapInput }> = [];
            for (const span of lineTable) {
              const rawMap = getRawMap(span.mod);
              if (rawMap) {
                sections.push({ offset: { line: span.startLine - 1, column: 0 }, map: rawMap });
              }
            }
            serializedMap = JSON.stringify({ version: 3, file: "index.bundle", sections });
          }
          return serializedMap;
        },
        moduleCount: this.modules.size,
        buildMs: performance.now() - t0,
        lineTable,
      };
      this.lastBundle = out;
      this.lastEntryId = entryId;
      this.bundleDirty = false;
      this.diskCache.scheduleFlush();
      return out;
    })();

    this.lastEntryId = entryId;
    this.inFlightBuild = buildPromise;
    try {
      return await buildPromise;
    } finally {
      if (this.inFlightBuild === buildPromise) this.inFlightBuild = null;
    }
  }

  private isSourceFile(file: string): boolean {
    const added = this.options.adapter.extensions?.(this.options.platform) ?? [];
    return SOURCE_FILE_RE.test(file) || added.some((ext) => file.endsWith(ext));
  }

  async handleFileEvent(event: "change" | "add" | "unlink", changedFile: string): Promise<HmrPatchResult | null> {
    const t0 = performance.now();
    const abs = resolve(changedFile);
    const targets = new Set<string>();

    if (event === "change" && this.modules.has(abs)) targets.add(abs);
    if (event !== "unlink" && !this.isSourceFile(abs)) {
      for (const id of this.modules.keys()) if (id.startsWith(`${abs}?`)) targets.add(id);
    }
    if (!this.isSourceFile(abs)) for (const id of this.refreshAssets(abs)) targets.add(id);
    for (const id of this.watchedBy.get(abs) ?? []) if (this.modules.has(id)) targets.add(id);
    if (event === "add" || event === "unlink") {
      this.resolveCtx.invalidateCaches();
      this.verifiedTargets.clear();
      this.diskCache.invalidateDirs();
      const existing = this.modules.get(abs);
      if (existing) targets.add(abs);
      if (event === "unlink") {
        this.diskCache.delete(abs);
        targets.delete(abs);
        this.stale.delete(abs);
        for (const importer of this.importers.get(abs) ?? []) targets.add(importer);
        if (existing) this.unrecordEdges(existing);
        this.modules.delete(abs);
      }
    }

    this.options.adapter.onFileEvent?.(event, abs, this.options, {
      hasModule: (id) => this.modules.has(id),
      invalidate: (id) => {
        targets.add(id);
      },
      moduleIds: () => this.modules.keys(),
    });

    for (const id of targets) {
      this.stale.delete(id);
      this.stale.add(id);
    }
    const mayFixStale = event === "add" || this.isSourceFile(abs);
    if (targets.size === 0 && !(mayFixStale && this.stale.size > 0)) return null;

    this.bundleDirty = true;
    const patches = await this.compileStale();
    if (patches.length === 0) return null;
    try {
      const roots = patches.flatMap((m) => Object.values(m.deps));
      await this.ensureGraph(roots, patches);
    } catch (error) {
      for (const mod of patches) this.stale.add(mod.id);
      this.showsError = true;
      throw error;
    }
    this.diskCache.scheduleFlush();

    // Collect inverse dependency closure for the changed modules so the client Fast Refresh engine has exact parents.
    const inverseDeps: Record<string, string[]> = {};
    const visited = new Set<string>();
    const changedIds = patches.map((m) => m.id);
    const walk = [...changedIds];
    while (walk.length > 0) {
      const cur = walk.pop()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      const parents = this.importers.get(cur);
      if (!parents || parents.size === 0) continue;
      inverseDeps[cur] = [...parents];
      for (const parent of parents) {
        if (!visited.has(parent)) walk.push(parent);
      }
    }

    const seq = ++this.patchSeq;
    return {
      modules: patches.map((m) => ({ id: m.id, code: m.code, deps: m.deps, url: this.recordPatch(m, seq) })),
      changedIds,
      inverseDeps,
      changeId: `${this.options.platform}-${seq}`,
      elapsedMs: performance.now() - t0,
    };
  }

  /** Fast Refresh revisions by URL path, so frames keep mapping to the code that was running. */
  private readonly patched = new Map<string, CompiledDevModule>();

  private recordPatch(mod: CompiledDevModule, seq: number): string {
    const file = relative(this.options.root, mod.id).replaceAll("\\", "/").replaceAll("../", "_/");
    const path = `${HMR_PATH}/${seq}/${file.split("/").map(encodeURIComponent).join("/")}`;
    this.patched.set(path, mod);
    if (this.patched.size > MAX_PATCHED_MODULES) this.patched.delete(this.patched.keys().next().value!);
    return `${path}?platform=${this.options.platform}`;
  }

  /** The source map for a Fast Refresh revision; the function wrapper adds one line above the module. */
  getPatchMap(path: string): string | null {
    const mod = this.patched.get(path);
    const map = mod && this.getRawMap(mod);
    return map ? JSON.stringify({ version: 3, sections: [{ offset: { line: 1, column: 0 }, map }] }) : null;
  }

  /** Finds the module a generated position belongs to, and the line inside it. */
  private locate(file: string, line: number): { mod: CompiledDevModule; line: number } | null {
    const path = file.startsWith("http") ? new URL(file).pathname : "";
    if (path.startsWith(HMR_PATH)) {
      const mod = this.patched.get(path);
      return mod ? { mod, line: Math.max(1, line - 1) } : null;
    }
    const table = this.lastBundle?.lineTable ?? [];
    let lo = 0;
    let hi = table.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const span = table[mid]!;
      if (line < span.startLine) hi = mid - 1;
      else if (line > span.endLine) lo = mid + 1;
      else return { mod: span.mod, line: line - span.startLine + 1 };
    }
    return null;
  }

  symbolicate(frames: readonly SymbolicateInputFrame[]): SymbolicateOutputFrame[] {
    return frames.map((frame) => {
      const file = frame.file ?? null;
      const unmapped: SymbolicateOutputFrame = {
        file,
        lineNumber: frame.lineNumber ?? null,
        column: frame.column ?? null,
        methodName: frame.methodName ?? null,
        collapse: file?.startsWith("http") ?? false,
      };
      const found = file && frame.lineNumber != null ? this.locate(file, frame.lineNumber) : null;
      if (!found) return unmapped;

      const { mod, line } = found;
      const map = this.getTraceMap(mod);
      const orig = map && originalPositionFor(map, { line, column: Math.max(0, frame.column ?? 0) });
      return {
        ...unmapped,
        file: orig?.source || mod.id,
        lineNumber: orig?.line ?? line,
        column: orig?.column ?? unmapped.column,
        methodName: unmapped.methodName ?? orig?.name ?? null,
        collapse: mod.id.startsWith("\0") || mod.id.includes("/node_modules/"),
      };
    });
  }
}
