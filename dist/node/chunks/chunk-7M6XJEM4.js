import {
  DevModuleDiskCache,
  METRO_EXPORTS_RUNTIME,
  VIRTUAL_ASSET_PREFIX,
  VIRTUAL_EMPTY,
  VIRTUAL_ENTRY,
  applyMetroExports,
  buildNativeDefines,
  createNativeResolvePlugin,
  createNativeTransformPlugins,
  discoverAsset,
  expectsJavaScript,
  findHermesc,
  hashContent,
  isUserNativePlugin,
  isWebOnlyPlugin,
  loadVite,
  mergeUserViteConfig,
  parseAstSync,
  platformExtensions,
  readModuleSyntax,
  readReactNativeVersion,
  readStringLiteral,
  readUserConfig,
  resolveAppEntry,
  resolveMainModuleName,
  resolveNativeOptions,
  stripScriptQuery,
  toJavaScript,
  validatePort,
  walkAst,
  withViteSafeErrorCapture
} from "./chunk-DDKDSJTF.js";
import {
  parseHmrClientMessage,
  parseOpenStackFrameRequest,
  parseSymbolicateRequest
} from "./chunk-E73TPFPB.js";

// src/core/dev-server.ts
import { spawn } from "node:child_process";
import { existsSync as existsSync3, readFileSync as readFileSync4, statSync as statSync2 } from "node:fs";
import { createRequire as createRequire2 } from "node:module";
import { connect } from "node:net";
import { extname as extname2, join as join2, relative as relative2, resolve as resolve3 } from "node:path";

// src/cli/doctor.ts
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
function hasInstalledPackage(projectRoot, pkgName) {
  try {
    createRequire(join(resolve(projectRoot), "package.json")).resolve(`${pkgName}/package.json`);
    return true;
  } catch {
    return false;
  }
}
function runDoctor(projectRoot) {
  const absRoot = resolve(projectRoot);
  const req = createRequire(join(absRoot, "package.json"));
  let failures = 0;
  const check = (label, fn) => {
    try {
      console.log(`  [ok]   ${label}: ${fn()}`);
    } catch (error) {
      failures++;
      console.log(`  [fail] ${label}: ${error.message}`);
    }
  };
  const warn = (label, msg) => console.log(`  [warn] ${label}: ${msg}`);
  console.log(`vite-native doctor (${absRoot})
`);
  check("vite", () => {
    const pkg = req("vite/package.json");
    const major = Number(pkg.version.split(".")[0]);
    if (major < 8) throw new Error(`found Vite ${pkg.version}, Vite 8+ is required`);
    return `v${pkg.version}`;
  });
  check("react-native", () => {
    const version = readReactNativeVersion(absRoot);
    if (!version) throw new Error("not installed");
    return `v${version}`;
  });
  check("hermesc", () => findHermesc(absRoot));
  check("entry (android)", () => {
    const e = resolveAppEntry(absRoot, "android");
    return e.kind === "expo-app-entry" ? `expo/AppEntry -> ${e.appComponentPath}` : e.path;
  });
  if (hasInstalledPackage(absRoot, "expo")) {
    console.log("  [ok]   expo: installed");
  } else {
    console.log("  [info] expo: not installed (bare React Native mode)");
  }
  if (!hasInstalledPackage(absRoot, "@babel/core")) {
    warn(
      "@babel/core",
      "not installed — Flow stripping, RN codegen, Worklets, and Hermes loop transforms require `@babel/core`"
    );
  }
  if (!hasInstalledPackage(absRoot, "react-refresh")) {
    warn("react-refresh", "not installed — React Fast Refresh requires `react-refresh` (bundled with Expo)");
  }
  for (const name of ["metro.config.js", "metro.config.cjs", "metro.config.ts"]) {
    const metroPath = join(absRoot, name);
    if (!existsSync(metroPath)) continue;
    const text = readFileSync(metroPath, "utf8");
    if (text.includes("react-native-svg-transformer")) {
      warn(
        name,
        "uses `react-native-svg-transformer` -> add an SVG Vite plugin (e.g. `vite-plugin-svgr`) in `vite.config.ts`"
      );
    }
    if (text.includes("withNativeWind")) {
      warn(name, "uses `withNativeWind` -> NativeWind is not supported yet: it needs Metro");
    }
    if (text.includes("assetExts")) {
      warn(
        name,
        "customizes `resolver.assetExts` -> pass custom extensions via `viteNative({ assetExtensions: [...] })`"
      );
    }
    if (/unstable_conditionNames|resolverMainFields/.test(text)) {
      warn(
        name,
        "customizes which package files are used -> set the same in `viteNative({ resolve: { conditions, mainFields } })`"
      );
    }
  }
  const gradlePath = join(absRoot, "android", "app", "build.gradle");
  if (existsSync(gradlePath)) {
    const text = readFileSync(gradlePath, "utf8");
    if (text.includes("vite-native")) console.log("  [ok]   android/app/build.gradle: wired to vite-native");
    else
      warn(
        "android/app/build.gradle",
        "not wired yet — run `vite-native init` or `npx expo prebuild` with the Expo plugin"
      );
  }
  const xcodeEnvPath = join(absRoot, "ios", ".xcode.env.local");
  if (existsSync(join(absRoot, "ios"))) {
    const text = existsSync(xcodeEnvPath) ? readFileSync(xcodeEnvPath, "utf8") : "";
    if (text.includes("vite-native")) console.log("  [ok]   ios/.xcode.env.local: wired to vite-native");
    else
      warn(
        "ios/.xcode.env.local",
        "not wired yet — run `vite-native init` or `npx expo prebuild` with the Expo plugin"
      );
  }
  return failures > 0 ? 1 : 0;
}

// src/core/dev-bundle.ts
import { readFileSync as readFileSync2, statSync } from "node:fs";
import { basename, dirname, extname, relative, resolve as resolve2 } from "node:path";
import remapping from "@jridgewell/remapping";
import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";
import { transform as esbuildTransform } from "esbuild";

// src/core/hook-filter.ts
import { matchesGlob } from "node:path";
function matchesAny(patterns, value, matchesText) {
  return [patterns].flat().some((pattern) => {
    if (typeof pattern === "string") return matchesText(value, pattern);
    pattern.lastIndex = 0;
    return pattern.test(value);
  });
}
function matches(filter, value, matchesText) {
  if (!filter) return true;
  const isList = typeof filter === "string" || filter instanceof RegExp || Array.isArray(filter);
  const { include, exclude } = isList ? { include: filter } : filter;
  if (exclude && matchesAny(exclude, value, matchesText)) return false;
  return !include || matchesAny(include, value, matchesText);
}
function matchesHookFilter(filter, id, code = "") {
  return matches(filter?.id, id, (value, glob) => matchesGlob(value.replaceAll("\\", "/"), glob)) && matches(filter?.code, code, (value, text) => value.includes(text));
}

// src/core/dev-bundle.ts
var VIRTUAL_OPTIONAL_PREFIX = "\0vite-native:optional:";
var HMR_PATH = "/__vite_native_hmr";
var MAX_PATCHED_MODULES = 500;
var SOURCE_FILE_RE = /\.(?:[cm]?[jt]sx?|json)$/;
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
      text: `Promise.resolve().then(function(){var __m=require(${JSON.stringify(spec)});return __m&&__m.__esModule?__m:Object.assign({},__m,{default:__m});})`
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
function esbuildLoaderFor(id) {
  const ext = extname(id).toLowerCase();
  if (ext === ".ts" || ext === ".mts" || ext === ".cts") return "ts";
  if (ext === ".tsx") return "tsx";
  if (ext === ".jsx" || ext === ".js" || ext === ".mjs" || ext === ".cjs") return "jsx";
  return "js";
}
var NUMBERED_FUNCTION_RE = /\b(?:function\*?|class)\s+([\w$]*(?:\d|_default))(?![\w$])|(?<![.\w$])([\w$]*(?:\d|_default))\s*=\s*(?=async\b|function\b|class\b|\(|[\w$]+\s*=>)/g;
function hasRenamedFunction(output, source) {
  for (const [, declared, assigned] of output.matchAll(NUMBERED_FUNCTION_RE)) {
    const name = (declared ?? assigned).replaceAll("$", "\\$");
    if (!new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(source)) return true;
  }
  return false;
}
function countLines(text) {
  let count = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return count;
}
var BUILTIN_VIRTUAL_LOAD_PLUGINS = /* @__PURE__ */ new Set(["vite-native:resolve", "vite-native:react-native-adapter"]);
var TRY_BLOCK_RE = /\btry\s*\{/;
var VIRTUAL_CONTEXT_SPEC_PREFIX = "virtual:vite-native/context/";
function isNodeModulePath(id) {
  return id.includes("/node_modules/") || id.includes("\\node_modules\\");
}
function isPluginActiveForNativeEnv(plugin, env) {
  if (isWebOnlyPlugin(plugin.name)) return false;
  if (typeof plugin.applyToEnvironment === "function") {
    try {
      const applied = plugin.applyToEnvironment(env);
      if (applied === false) return false;
    } catch {
      return false;
    }
  }
  return true;
}
var NativeDevBundler = class {
  options;
  diskCache;
  env;
  resolveCtx;
  modules = /* @__PURE__ */ new Map();
  importers = /* @__PURE__ */ new Map();
  lastBundle = null;
  lastEntryId = null;
  bundleDirty = true;
  inFlightBuild = null;
  define;
  activePlugins;
  hasCustomFileLoadPlugins;
  hasUserResolvers;
  patchSeq = 0;
  constructor(options, env, resolveCtx, extraDefine = {}, alias = {}, configFiles = []) {
    this.options = options;
    this.env = env;
    this.resolveCtx = resolveCtx;
    this.define = {
      ...buildNativeDefines(options, extraDefine),
      "import.meta.hot": "module.hot"
    };
    this.activePlugins = env.config.plugins.filter((p) => isPluginActiveForNativeEnv(p, env));
    this.hasCustomFileLoadPlugins = this.activePlugins.some(
      (p) => Boolean(p.load) && !BUILTIN_VIRTUAL_LOAD_PLUGINS.has(p.name)
    );
    this.hasUserResolvers = this.activePlugins.some((p) => Boolean(p.resolveId) && isUserNativePlugin(p));
    this.diskCache = new DevModuleDiskCache({
      options,
      define: this.define,
      alias,
      pluginNames: this.activePlugins.map((p) => p.name).sort(),
      configFiles: [...configFiles, ...env.config.configFileDependencies]
    });
  }
  get assets() {
    return this.resolveCtx.assets;
  }
  flushCache() {
    this.diskCache.flushSync();
  }
  async resolveDep(spec, importer, { optional = false, required = false }) {
    const request = { kind: required ? "require-call" : "import-statement" };
    if (spec === "react-native" || spec.startsWith("react-native/")) {
      if (this.hasUserResolvers) {
        const viaPlugins = await this.env.pluginContainer.resolveId(spec, importer, request);
        if (viaPlugins && !viaPlugins.external && !/[\\/]react-native-web[\\/]/.test(viaPlugins.id)) {
          return stripScriptQuery(viaPlugins.id);
        }
      }
      const nativeResolver = this.activePlugins.find(
        (p) => p.name === "vite-native:resolve" || p.name === `vite-native:env-resolve:${this.options.platform}`
      );
      const hook = nativeResolver?.resolveId;
      if (hook) {
        const handler = typeof hook === "function" ? hook : hook.handler;
        const direct = await handler.call(
          this.createHookContext(importer),
          spec,
          importer
        );
        const directId = typeof direct === "string" ? direct : direct && typeof direct === "object" && "id" in direct && typeof direct.id === "string" ? direct.id : null;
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
  extractHookCode(out) {
    if (typeof out === "string") return out;
    if (out && typeof out === "object" && "code" in out && typeof out.code === "string") {
      return out.code;
    }
    return null;
  }
  createHookContext(currentId) {
    const pluginContainer = this.env.pluginContainer;
    return {
      environment: this.env,
      meta: { ...pluginContainer.minimalContext.meta, watchMode: true },
      resolve: (spec, importer) => pluginContainer.resolveId(spec, importer ?? currentId),
      addWatchFile: (file) => {
        const abs = resolve2(this.options.root, file);
        this.watchedBy.set(abs, (this.watchedBy.get(abs) ?? /* @__PURE__ */ new Set()).add(currentId));
        this.watchers.add(currentId);
      },
      warn: (msg) => {
        console.warn(`[vite-native:${this.options.platform}]`, typeof msg === "string" ? msg : msg.message ?? msg);
      },
      error: (err, position) => {
        const error = typeof err === "string" ? new Error(err) : err;
        throw typeof position === "object" ? Object.assign(error, { loc: position }) : error;
      }
    };
  }
  /** Runs a hook of a plugin. Its errors say which file they are about, as in Rollup. */
  async callHook(handler, context, id, ...args) {
    try {
      return await handler.apply(context, args);
    } catch (error) {
      if (error instanceof Error) error.id ??= id;
      throw error;
    }
  }
  async runPluginLoad(id) {
    const ctx = this.createHookContext(id);
    for (const plugin of this.activePlugins) {
      const hook = plugin.load;
      if (!hook) continue;
      const filter = typeof hook === "function" ? void 0 : hook.filter;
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
  async runPluginTransform(rawCode, id) {
    let code = rawCode;
    const maps = [];
    const ctx = this.createHookContext(id);
    let isJavaScript = false;
    for (const plugin of this.activePlugins) {
      const hook = plugin.transform;
      if (!hook) continue;
      const handler = typeof hook === "function" ? hook : hook.handler;
      const filter = typeof hook === "function" ? void 0 : hook.filter;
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
  verifiedTargets = /* @__PURE__ */ new Set();
  /** Files registered with `this.addWatchFile()` -> the modules built from them. */
  watchedBy = /* @__PURE__ */ new Map();
  /** Modules built from more than their own file, which is all that the disk cache compares. */
  watchers = /* @__PURE__ */ new Set();
  /** Re-reads the images and fonts stored next to `abs`, and returns the modules to rebuild. */
  refreshAssets(abs) {
    const rebuild = [];
    for (const [path, asset] of this.assets) {
      if (dirname(path) !== dirname(abs)) continue;
      const id = `${VIRTUAL_ASSET_PREFIX}${path}`;
      const fresh = discoverAsset(path, this.options.root, this.options.platform);
      if (!fresh) {
        this.assets.delete(path);
        this.modules.delete(id);
        rebuild.push(...this.importers.get(id) ?? []);
      } else if (String([fresh.files, fresh.fileHashes]) !== String([asset.files, asset.fileHashes])) {
        this.assets.set(path, fresh);
        if (this.modules.has(id)) rebuild.push(id);
      }
    }
    return rebuild;
  }
  isCachedTargetValid(importer, spec, target) {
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
  recordResolvedDirs(importer, target) {
    if (!isNodeModulePath(target)) {
      const targetDir = dirname(target);
      this.diskCache.recordDir(targetDir);
      if (basename(target).startsWith("index.")) this.diskCache.recordDir(dirname(targetDir));
    }
    if (!isNodeModulePath(importer)) {
      this.diskCache.recordDir(dirname(importer));
    }
  }
  async resolveDepsFromCache(id, cached) {
    const deps = {};
    if (cached.specs.length === 0) return deps;
    const optional = new Set(cached.optionalSpecs);
    const required = new Set(cached.requiredSpecs);
    const resolved = /* @__PURE__ */ new Map();
    const toResolve = [];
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
            required: required.has(spec)
          });
          return [spec, target];
        })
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
      const json = readFileSync2(id, "utf8");
      const code = `module.exports = ${json.trim()};`;
      return { id, code, deps: {}, map: null, rawMap: null, lineCount: countLines(code) };
    }
    const isVirtual = id.startsWith("\0");
    const isNodeModule = !isVirtual && isNodeModulePath(id);
    let st = null;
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
          const deps2 = await this.resolveDepsFromCache(id, cached);
          return {
            id,
            code: cached.code,
            deps: deps2,
            map: null,
            rawMap: null,
            lineCount: cached.lineCount
          };
        }
      }
    }
    const rawCode = await this.runPluginLoad(id) ?? readFileSync2(id, "utf8");
    let rawHash = "";
    if (!isVirtual && this.diskCache.enabled) {
      rawHash = hashContent(rawCode);
      const cached = this.diskCache.getByHash(id, rawHash, st?.mtimeMs ?? 0, st?.size ?? rawCode.length);
      if (cached) {
        const deps2 = await this.resolveDepsFromCache(id, cached);
        return {
          id,
          code: cached.code,
          deps: deps2,
          map: null,
          rawMap: null,
          lineCount: cached.lineCount
        };
      }
    }
    const { code: transformedCode, map: transformMap } = await this.runPluginTransform(rawCode, id);
    const loader = isVirtual ? id.endsWith(".ts") ? "ts" : "js" : esbuildLoaderFor(id);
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
      define: { ...this.define, this: strict ? "undefined" : "globalThis" }
    };
    let cjs = await esbuildTransform(transformedCode, esbuildOptions);
    if (hasRenamedFunction(cjs.code, transformedCode)) {
      cjs = await esbuildTransform(transformedCode, { ...esbuildOptions, keepNames: true });
    }
    const compiled = rewriteDynamicImportsForHermes(applyMetroExports(cjs.code, exports), id, this.options.root);
    const cjsCode = strict ? `"use strict";
${compiled}` : compiled;
    let rawMap = null;
    if (transformMap && cjs.map) {
      rawMap = remapping([cjs.map, transformMap], () => null);
    } else if (cjs.map) {
      rawMap = JSON.parse(cjs.map);
    }
    if (rawMap && typeof rawMap === "object" && "sources" in rawMap && rawMap.sources.length === 1) {
      rawMap.sources = [id];
    }
    if (strict && rawMap && typeof rawMap === "object" && "mappings" in rawMap) {
      rawMap = { ...rawMap, mappings: `;${rawMap.mappings}` };
    }
    const specs = extractStaticRequires(cjsCode);
    const optionalSpecs = specs.length > 0 && TRY_BLOCK_RE.test(cjsCode) ? findTryGuardedRequires(cjsCode, id, this.options.root) : null;
    const deps = {};
    const resolvedList = await Promise.all(
      specs.map(async (spec) => {
        const target = await this.resolveDep(spec, id, {
          optional: optionalSpecs?.has(spec),
          required: !imports.has(spec)
        });
        return [spec, target];
      })
    );
    for (const [spec, target] of resolvedList) deps[spec] = target;
    const lineCount = countLines(cjsCode);
    if (!isVirtual && this.diskCache.enabled && st && !this.watchers.has(id) && !specs.some((spec) => spec.startsWith(VIRTUAL_CONTEXT_SPEC_PREFIX))) {
      let resolvedDeps;
      if (specs.length > 0) {
        const cachedDeps = {};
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
          ...resolvedDeps ? { resolvedDeps } : {}
        },
        rawMap
      );
    }
    return {
      id,
      code: cjsCode,
      deps,
      map: null,
      rawMap,
      lineCount
    };
  }
  getRawMap(mod) {
    if (mod.rawMap) return mod.rawMap;
    if (mod.id.startsWith("\0")) return null;
    const loaded = this.diskCache.getRawMap(mod.id);
    if (loaded) mod.rawMap = loaded;
    return loaded;
  }
  getTraceMap(mod) {
    if (mod.map) return mod.map;
    const raw = this.getRawMap(mod);
    if (!raw) return null;
    mod.map = new TraceMap(raw);
    return mod.map;
  }
  unrecordEdges(mod) {
    for (const target of Object.values(mod.deps)) {
      const set = this.importers.get(target);
      if (!set) continue;
      set.delete(mod.id);
      if (set.size === 0) this.importers.delete(target);
    }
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
  /** Compiles everything that `roots` need, and adds the new modules to `compiled`, also when one of them fails. */
  async ensureGraph(roots, compiled = []) {
    const found = /* @__PURE__ */ new Map();
    const started = /* @__PURE__ */ new Set();
    let hasFailed = false;
    const visit = async (id) => {
      if (hasFailed || started.has(id)) return;
      started.add(id);
      const mod = this.modules.get(id) ?? await this.compileModule(id);
      found.set(id, mod);
      await Promise.all(Object.values(mod.deps).map(visit));
    };
    try {
      await Promise.all(roots.map(visit));
    } finally {
      hasFailed = true;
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
  stale = /* @__PURE__ */ new Set();
  /** Whether the last update failed. */
  showsError = false;
  async compileStale() {
    const compiled = [];
    try {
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
  async buildBundle(entryOverride) {
    const t0 = performance.now();
    const entryId = entryOverride ? resolve2(this.options.root, entryOverride) : VIRTUAL_ENTRY;
    if (!this.bundleDirty && this.lastBundle && this.lastEntryId === entryId) {
      const cached = this.lastBundle;
      return {
        code: cached.code,
        get map() {
          return cached.map;
        },
        moduleCount: cached.moduleCount,
        buildMs: performance.now() - t0,
        lineTable: cached.lineTable
      };
    }
    if (this.inFlightBuild && this.lastEntryId === entryId) {
      return this.inFlightBuild;
    }
    const buildPromise = (async () => {
      await this.compileStale();
      await this.ensureGraph([entryId]);
      const useFastRefresh = this.options.adapter.useReactFastRefresh?.(this.options) ?? false;
      const prelude = devRuntimePrelude(this.options.dev, entryId, useFastRefresh);
      const parts = [prelude];
      const lineTable = [];
      let currentLine = countLines(prelude);
      for (const mod of this.modules.values()) {
        const header = `__vn_define(${JSON.stringify(mod.id)}, function(require, exports, module, __filename, __dirname, $RefreshReg$, $RefreshSig$) {
`;
        const footer = `
}, ${JSON.stringify(mod.deps)});
`;
        const startLine = currentLine + 1;
        const endLine = startLine + mod.lineCount - 1;
        lineTable.push({ mod, startLine, endLine });
        parts.push(header, mod.code, footer);
        currentLine += mod.lineCount + 2;
      }
      parts.push(`__vn_require(${JSON.stringify(entryId)});
`);
      parts.push(`//# sourceMappingURL=/index.bundle.map?platform=${this.options.platform}
`);
      const code = parts.join("");
      let serializedMap = null;
      const getRawMap = (mod) => this.getRawMap(mod);
      const out = {
        code,
        get map() {
          if (serializedMap === null) {
            const sections = [];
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
        lineTable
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
  isSourceFile(file) {
    const added = this.options.adapter.extensions?.(this.options.platform) ?? [];
    return SOURCE_FILE_RE.test(file) || added.some((ext) => file.endsWith(ext));
  }
  async handleFileEvent(event, changedFile) {
    const t0 = performance.now();
    const abs = resolve2(changedFile);
    const targets = /* @__PURE__ */ new Set();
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
      moduleIds: () => this.modules.keys()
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
    const inverseDeps = {};
    const visited = /* @__PURE__ */ new Set();
    const changedIds = patches.map((m) => m.id);
    const walk = [...changedIds];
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
    const seq = ++this.patchSeq;
    return {
      modules: patches.map((m) => ({ id: m.id, code: m.code, deps: m.deps, url: this.recordPatch(m, seq) })),
      changedIds,
      inverseDeps,
      changeId: `${this.options.platform}-${seq}`,
      elapsedMs: performance.now() - t0
    };
  }
  /** Fast Refresh revisions by URL path, so frames keep mapping to the code that was running. */
  patched = /* @__PURE__ */ new Map();
  recordPatch(mod, seq) {
    const file = relative(this.options.root, mod.id).replaceAll("\\", "/").replaceAll("../", "_/");
    const path = `${HMR_PATH}/${seq}/${file.split("/").map(encodeURIComponent).join("/")}`;
    this.patched.set(path, mod);
    if (this.patched.size > MAX_PATCHED_MODULES) this.patched.delete(this.patched.keys().next().value);
    return `${path}?platform=${this.options.platform}`;
  }
  /** The source map for a Fast Refresh revision; the function wrapper adds one line above the module. */
  getPatchMap(path) {
    const mod = this.patched.get(path);
    const map = mod && this.getRawMap(mod);
    return map ? JSON.stringify({ version: 3, sections: [{ offset: { line: 1, column: 0 }, map }] }) : null;
  }
  /** Finds the module a generated position belongs to, and the line inside it. */
  locate(file, line) {
    const path = file.startsWith("http") ? new URL(file).pathname : "";
    if (path.startsWith(HMR_PATH)) {
      const mod = this.patched.get(path);
      return mod ? { mod, line: Math.max(1, line - 1) } : null;
    }
    const table = this.lastBundle?.lineTable ?? [];
    let lo = 0;
    let hi = table.length - 1;
    while (lo <= hi) {
      const mid = lo + hi >> 1;
      const span = table[mid];
      if (line < span.startLine) hi = mid - 1;
      else if (line > span.endLine) lo = mid + 1;
      else return { mod: span.mod, line: line - span.startLine + 1 };
    }
    return null;
  }
  symbolicate(frames) {
    return frames.map((frame) => {
      const file = frame.file ?? null;
      const unmapped = {
        file,
        lineNumber: frame.lineNumber ?? null,
        column: frame.column ?? null,
        methodName: frame.methodName ?? null,
        collapse: file?.startsWith("http") ?? false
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
        collapse: mod.id.startsWith("\0") || mod.id.includes("/node_modules/")
      };
    });
  }
};

// src/core/dev-errors.ts
import { existsSync as existsSync2, readFileSync as readFileSync3 } from "node:fs";
import { isAbsolute } from "node:path";
import { codeFrameColumns } from "@babel/code-frame";
function codeFrameOf(stack) {
  const isCollapsed = stack.every(({ collapse }) => collapse);
  for (const { file, lineNumber, column, collapse } of stack) {
    if (collapse && !isCollapsed || lineNumber === null || !file || !isAbsolute(file) || !existsSync2(file)) continue;
    const start = { line: lineNumber, column: (column ?? 0) + 1 };
    return {
      content: codeFrameColumns(readFileSync3(file, "utf8"), { start }, { forceColor: true }),
      location: { row: lineNumber, column: column ?? 0 },
      fileName: file
    };
  }
  return null;
}
function describeCompileError(error) {
  const err = error;
  const babel = /^(.+?): .* \((\d+):(\d+)\)\n\n/.exec(err.message ?? "");
  if (babel) {
    const [, filename2, line2, column2] = babel;
    return { message: `SyntaxError: ${err.message}`, filename: filename2, line: Number(line2), column: Number(column2) };
  }
  const detail = err.errors?.[0] ?? err;
  const loc = detail.location ?? detail.loc;
  const filename = loc?.file ?? (detail.id?.startsWith("\0") ? void 0 : detail.id);
  const fullMessage = err.message ?? String(error);
  const named = !filename || fullMessage.includes(filename) ? fullMessage : `${filename}: ${fullMessage}`;
  if (!filename || !loc?.line) return { message: named, filename };
  const { line, column = 0 } = loc;
  let text = (detail.text ?? detail.message ?? "").split("\n")[0].trim();
  if (text.startsWith(filename)) text = text.slice(filename.length).replace(/^(?::\d+)*:?\s*/, "");
  let source;
  try {
    source = readFileSync3(filename, "utf8");
  } catch {
  }
  const isOriginalLine = loc.lineText === void 0 || source?.split("\n")[line - 1] === loc.lineText;
  if (source === void 0 || !isOriginalLine) return { message: named, filename };
  return {
    message: `SyntaxError: ${filename}: ${text} (${line}:${column})

${codeFrameColumns(source, { start: { line, column: column + 1 } })}`,
    filename,
    line,
    column
  };
}

// src/core/device-log.ts
import { format, styleText } from "node:util";
var COLLAPSED_TIMEOUT_MS = 3e3;
var TAGS = {
  error: { text: "ERROR", color: "red" },
  warn: { text: "WARN", color: "yellow" },
  info: { text: "INFO", color: "white" },
  debug: { text: "DEBUG", color: "white" },
  group: { text: "GROUP", color: "white" }
};
function createDeviceLogger(platform, print = console.log, collapsedTimeoutMs = COLLAPSED_TIMEOUT_MS) {
  const groups = [];
  let guard;
  const write = (level, text) => {
    const tag = TAGS[level] ?? { text: "LOG", color: "white" };
    const label = styleText(["inverse", tag.color, "bold"], ` ${tag.text} `);
    print(`${label} ${"  ".repeat(groups.length)}[${platform}] ${text}`);
  };
  const reset = () => {
    clearTimeout(guard);
    groups.length = 0;
  };
  return {
    reset,
    log(level, data) {
      if (level === "groupEnd") {
        groups.pop();
        if (groups.length === 0) clearTimeout(guard);
        return;
      }
      if (level === "groupCollapsed") {
        groups.push(level);
        clearTimeout(guard);
        guard = setTimeout(() => {
          if (!groups.includes("groupCollapsed")) return;
          reset();
          write("warn", "Expected `console.groupEnd` to be called after `console.groupCollapsed`.");
        }, collapsedTimeoutMs);
        guard.unref();
        return;
      }
      if (!groups.includes("groupCollapsed")) write(level, format(...data).trimEnd());
      if (level === "group") groups.push(level);
    }
  };
}

// src/core/dev-server.ts
var MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
  ".xml": "application/xml",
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
      const r = createRequire2(target);
      roots.push(r);
      return r;
    } catch {
      return void 0;
    }
  };
  const appReq = createRequire2(join2(root, "package.json"));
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
  roots.push(createRequire2(import.meta.url));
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
  if (!editor || !existsSync3(file)) return;
  const target = lineNumber ? `${file}:${lineNumber}` : file;
  const args = /code|cursor|windsurf/i.test(editor) ? ["-g", target] : [target];
  try {
    const child = spawn(editor, args, { stdio: "ignore", detached: true });
    child.unref();
  } catch {
  }
}
function createNativeEnvironmentSetup(input, platforms, userConfig) {
  const root = resolve3(input.root ?? process.cwd());
  const hasUserAlias = Object.keys(userConfig.alias).length > 0;
  const optsByPlatform = /* @__PURE__ */ new Map();
  const ctxByPlatform = /* @__PURE__ */ new Map();
  const pluginsByPlatform = /* @__PURE__ */ new Map();
  const plugins = [];
  const environments = {};
  let rnPackageEntry;
  try {
    rnPackageEntry = createRequire2(join2(root, "package.json")).resolve("react-native");
  } catch {
  }
  for (const platform of platforms) {
    const resolved = resolveNativeOptions({ ...input, root, platform, dev: true });
    optsByPlatform.set(platform, resolved);
    const { plugin: resolvePlugin, context: resolveCtx } = createNativeResolvePlugin(resolved, userConfig.alias);
    const { plugins: transformPlugins } = createNativeTransformPlugins(resolved);
    ctxByPlatform.set(platform, resolveCtx);
    pluginsByPlatform.set(platform, { resolve: resolvePlugin, transforms: transformPlugins });
    for (const p of [resolvePlugin, ...transformPlugins]) {
      plugins.push({
        ...p,
        applyToEnvironment(env) {
          return env.name === platform;
        }
      });
    }
    const envAliases = [];
    if (rnPackageEntry && !("react-native" in userConfig.alias)) {
      envAliases.push({ find: /^react-native$/, replacement: rnPackageEntry });
    }
    if (hasUserAlias) {
      for (const [find, replacement] of Object.entries(userConfig.alias)) {
        envAliases.push({ find, replacement });
      }
    }
    environments[platform] = {
      consumer: "server",
      resolve: {
        extensions: [...platformExtensions(resolved)],
        mainFields: [...resolved.resolve.mainFields],
        conditions: [...resolved.resolve.conditions],
        ...envAliases.length > 0 ? { alias: envAliases } : {}
      }
    };
  }
  return {
    optsByPlatform,
    ctxByPlatform,
    pluginsByPlatform,
    plugins,
    environments,
    define: userConfig.define,
    alias: userConfig.alias,
    configFiles: userConfig.configFiles ?? []
  };
}
function attachNativeDevProtocol(viteServer, setup, options) {
  const { root, port, platforms } = options;
  const bundlers = /* @__PURE__ */ new Map();
  const hmrClients = /* @__PURE__ */ new Map([
    ["android", /* @__PURE__ */ new Set()],
    ["ios", /* @__PURE__ */ new Set()]
  ]);
  const deviceLoggers = { android: createDeviceLogger("android"), ios: createDeviceLogger("ios") };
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
      bundler = new NativeDevBundler(opts, env, ctx, setup.define, setup.alias, setup.configFiles);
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
  const compiledVersion = /* @__PURE__ */ new Map();
  const versionOf = (file) => statSync2(file, { throwIfNoEntry: false })?.mtimeMs;
  const onFileEvent = (event, isRecheck = false) => (filePath) => {
    if (bundlers.size === 0) return;
    if (!isRecheck && event !== "unlink") {
      setTimeout(() => onFileEvent("change", true)(filePath), 75).unref();
    }
    hmrChain = hmrChain.then(async () => {
      const version = versionOf(filePath);
      if (isRecheck && (version === void 0 || version === compiledVersion.get(filePath))) return;
      compiledVersion.set(filePath, version);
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
          const info = describeCompileError(error);
          console.error(`  [vite-native:${platform}] compile error:
${info.message}`);
          broadcastHmr(platform, { type: "error", ...info });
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
  const symbolicateLog = (platform, text) => {
    const bundler = bundlers.get(platform);
    if (!bundler || !text.includes("\n    at ")) return text;
    const lines = text.split("\n").map((line) => {
      const [, methodName, file, lineNumber, column] = /^ {4}at (.*?) \((?:(.*):(\d+):(\d+)|native)\)\s*$/.exec(line) ?? [];
      if (methodName === void 0) return { line, internal: false, frame: false };
      if (!file) return { line, internal: true, frame: true };
      const [frame] = bundler.symbolicate([
        { file, methodName, lineNumber: Number(lineNumber), column: Number(column) - 1 }
      ]);
      const source = frame?.file?.startsWith(root) ? relative2(root, frame.file) : frame?.file;
      return {
        line: `    at ${methodName} (${source}:${frame?.lineNumber}:${(frame?.column ?? 0) + 1})`,
        internal: frame?.collapse ?? false,
        frame: true
      };
    });
    const hasOwnFrames = lines.some((l) => l.frame && !l.internal);
    return lines.filter((l) => !(hasOwnFrames && l.internal)).map((l) => l.line).join("\n");
  };
  const handleUpgrade = (req, socket, head) => {
    const parsed = new URL(req.url ?? "/", `http://localhost:${port}`);
    if (parsed.pathname === HMR_PATH) {
      const platform = parsed.searchParams.get("platform") === "ios" ? "ios" : "android";
      hmrWss.handleUpgrade(req, socket, head, (ws) => {
        hmrClients.get(platform)?.add(ws);
        deviceLoggers[platform].reset();
        const hello = { type: "connected" };
        ws.send(JSON.stringify(hello));
        ws.on("message", (raw) => {
          const text = typeof raw === "string" ? raw : Buffer.isBuffer(raw) ? raw.toString("utf8") : "";
          const msg = parseHmrClientMessage(text);
          if (!msg) return;
          const data = msg.data.filter((arg, i, all) => !(arg.includes("\n    at ") && all.indexOf(arg) < i)).map((arg) => symbolicateLog(platform, arg));
          if (options.onDeviceLog) {
            options.onDeviceLog(platform, msg.level, data);
          } else {
            deviceLoggers[platform].log(msg.level, data);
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
      if (frame) openFileInEditor(resolve3(root, frame.file), frame.lineNumber);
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
      const requested = parsed.searchParams.get("platform") ?? body.stack.map((f) => /[?&]platform=(android|ios)\b/.exec(f.file ?? "")?.[1]).find(Boolean);
      const platform = requested === "ios" || !(requested || bundlers.has("android")) ? "ios" : "android";
      const bundler = bundlers.get(platform);
      const stack = bundler ? bundler.symbolicate(body.stack) : body.stack.map((f) => ({
        file: f.file ?? null,
        lineNumber: f.lineNumber ?? null,
        column: f.column ?? null,
        methodName: f.methodName ?? null,
        collapse: false
      }));
      const response = { stack, codeFrame: codeFrameOf(stack) };
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(response));
      return;
    }
    if (pathname.startsWith("/assets/") || pathname === "/assets" && parsed.searchParams.has("unstable_path")) {
      const platform = parsed.searchParams.get("platform") === "ios" ? "ios" : "android";
      const rawRel = pathname === "/assets" ? (parsed.searchParams.get("unstable_path") ?? "").replace(/^\/+/, "") : decodeURIComponent(pathname.slice("/assets/".length));
      const relPart = rawRel.split("/").map((seg) => seg === "_" ? ".." : seg).join("/");
      const candidate = resolve3(root, relPart);
      let fileToServe;
      const discovered = discoverAsset(candidate, root, platform);
      if (discovered) {
        const scaleMatch = /@(\d+(?:\.\d+)?)x(?:\.(?:android|ios|native))?\.[^.]+$/.exec(candidate);
        const wantedScale = scaleMatch ? Number(scaleMatch[1]) : 1;
        const index = discovered.scales.findIndex((scale) => scale >= wantedScale);
        fileToServe = discovered.files.at(index);
      } else if (existsSync3(candidate)) {
        fileToServe = candidate;
      }
      if (fileToServe && existsSync3(fileToServe)) {
        const ext = extname2(fileToServe).toLowerCase();
        res.statusCode = 200;
        res.setHeader("Content-Type", MIME_BY_EXT[ext] ?? "application/octet-stream");
        res.setHeader("Cache-Control", "no-cache");
        res.end(readFileSync4(fileToServe));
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
        if (pathname.startsWith(HMR_PATH)) {
          const map = bundler.getPatchMap(pathname.slice(0, -".map".length));
          res.statusCode = map ? 200 : 404;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(map ?? "{}");
          return;
        }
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
        const { message, filename, line, column } = describeCompileError(error);
        console.error(`  [vite-native:${platform}] bundle error:
${message}`);
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        const errors = [{ description: message, filename, lineNumber: line }];
        const location = { filename: filename ?? "unknown file", lineNumber: line ?? 0, column: column ?? 0 };
        res.end(JSON.stringify({ type: "TransformError", message, errors, ...location }));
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
      for (const bundler of bundlers.values()) bundler.flushCache();
      bundlers.clear();
      hmrWss.close();
      messageWss.close();
      for (const endpoint of Object.values(devMiddlewareEndpoints)) endpoint.close();
    }
  };
}
async function assertPortFree(port) {
  if (port === 0) return;
  const probes = ["127.0.0.1", "::1"].map(
    (host) => new Promise((done) => {
      const socket = connect({ port, host });
      socket.once("connect", () => {
        socket.destroy();
        done(true);
      });
      socket.once("error", () => done(false));
    })
  );
  if ((await Promise.all(probes)).includes(true)) {
    const message = `vite-native: port ${port} is already in use. Stop the other server or choose another port.`;
    throw Object.assign(new Error(message), { code: "EADDRINUSE" });
  }
}
async function startNativeDevServer(input = {}) {
  const root = resolve3(input.root ?? process.cwd());
  const port = validatePort(input.port ?? 8081, "startNativeDevServer({ port })");
  await assertPortFree(port);
  const host = input.host === "localhost" ? "127.0.0.1" : input.host ?? true;
  const platforms = input.platforms ?? ["android", "ios"];
  if (hasInstalledPackage(root, "expo")) process.env.EXPO_DEV_SERVER_ORIGIN = `http://localhost:${port}`;
  const userConfig = await readUserConfig(input.loadViteConfig, root, "serve");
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
          ignored: [
            "**/.vite-native/**",
            "**/android/build/**",
            "**/ios/build/**",
            "**/ios/Pods/**",
            ...input.cacheDir ? [`${resolve3(input.cacheDir).replaceAll("\\", "/")}/**`] : []
          ]
        }
      },
      environments: setup.environments,
      plugins: [...userConfig.plugins ?? [], ...setup.plugins, devProtocolPlugin]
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
  hasInstalledPackage,
  runDoctor,
  matchesHookFilter,
  createNativeEnvironmentSetup,
  attachNativeDevProtocol,
  assertPortFree,
  startNativeDevServer
};
