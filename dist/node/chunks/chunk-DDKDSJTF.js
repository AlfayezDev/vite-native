import {
  assertNativePlatform
} from "./chunk-E73TPFPB.js";
import {
  babelEnvName,
  composeMaps,
  createBabelPluginResolver,
  readDiskCache,
  runBabelTransform,
  setDefaultNodeEnv,
  sha256Short,
  writeDiskCache
} from "./chunk-MOHXA56A.js";

// src/core/hermes.ts
import { spawnSync } from "node:child_process";
import { createHash as createHash4 } from "node:crypto";
import { existsSync as existsSync11, mkdirSync as mkdirSync4, readFileSync as readFileSync10, rmSync as rmSync3, statSync as statSync5, writeFileSync as writeFileSync4 } from "node:fs";
import { createRequire as createRequire9 } from "node:module";
import { dirname as dirname13, join as join17, relative as relative6, resolve as resolve12 } from "node:path";
import { pathToFileURL as pathToFileURL3 } from "node:url";
import remapping from "@jridgewell/remapping";

// src/core/analysis-cache.ts
import { mkdirSync as mkdirSync2, readFileSync as readFileSync2, renameSync as renameSync2, statSync as statSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { join as join4 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
import { deserialize as deserialize2, serialize as serialize2 } from "node:v8";

// src/core/dev-cache.ts
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { deserialize, serialize } from "node:v8";
var DEV_CACHE_SCHEMA_VERSION = "dev-cjs-v9";
var CONFIG_FILES = [
  "package.json",
  "tsconfig.json",
  "vite.config.ts",
  "vite.config.mts",
  "vite.config.js",
  "vite.config.mjs",
  "vite.config.cjs",
  "babel.config.js",
  "babel.config.cjs",
  "babel.config.mjs",
  ".babelrc",
  "app.json",
  "app.config.ts",
  "app.config.js",
  "app.config.mjs",
  "app.config.cjs"
];
var LOCK_FILES = ["pnpm-lock.yaml", "bun.lock", "bun.lockb", "package-lock.json", "yarn.lock"];
function hashContent(content) {
  return createHash("sha256").update(content).digest("hex").slice(0, 24);
}
function computeDevCacheFingerprint(params) {
  const { options, define, alias, pluginNames, configFiles = [] } = params;
  const h = createHash("sha256");
  const runtimeTag = "bun" in process.versions ? `bun-${process.versions.bun}` : `node-${process.versions.v8}`;
  h.update(DEV_CACHE_SCHEMA_VERSION);
  h.update(runtimeTag);
  const workletsKey = typeof options.worklets === "object" && options.worklets !== null ? {
    enabled: options.worklets.enabled ?? null,
    all: options.worklets.all ?? null,
    include: options.worklets.include?.map((r) => r.toString()) ?? null
  } : options.worklets;
  h.update(
    JSON.stringify({
      platform: options.platform,
      dev: options.dev,
      entryFile: options.entryFile ?? null,
      assetExtensions: options.assetExtensions,
      fastRefresh: options.fastRefresh,
      worklets: workletsKey,
      reactCompiler: options.reactCompiler,
      babel: options.babel ? {
        plugins: options.babel.plugins ?? null,
        include: options.babel.include?.map((r) => r.toString()) ?? null,
        exclude: options.babel.exclude?.map((r) => r.toString()) ?? null
      } : null,
      routerRoot: options.routerRoot ?? null,
      routerImportMode: options.routerImportMode,
      css: options.css,
      stubbedPackages: options.stubbedPackages,
      stubbedFiles: options.stubbedFiles,
      stubbedDirectories: options.stubbedDirectories,
      singletons: options.singletons,
      resolve: options.resolve,
      sourceExtensions: options.sourceExtensions,
      adapter: [options.adapter.name, options.adapter.cacheKey],
      define: Object.entries(define).sort(([a], [b]) => a.localeCompare(b)),
      alias: Object.entries(alias).sort(([a], [b]) => a.localeCompare(b)),
      plugins: pluginNames
    })
  );
  for (const rel of /* @__PURE__ */ new Set([...CONFIG_FILES, ...configFiles])) {
    const abs = resolve(options.root, rel);
    if (!existsSync(abs)) continue;
    try {
      h.update(`\0cfg:${rel}:`);
      h.update(readFileSync(abs));
    } catch {
    }
  }
  for (const rel of LOCK_FILES) {
    const abs = join(options.root, rel);
    if (!existsSync(abs)) continue;
    try {
      const st = statSync(abs);
      h.update(`\0lock:${rel}:${st.mtimeMs}:${st.size}`);
    } catch {
    }
  }
  return h.digest("hex").slice(0, 16);
}
function isDevDiskCacheEnabled() {
  return process.env.VITE_NATIVE_NO_CACHE !== "1";
}
var DevModuleDiskCache = class {
  enabled;
  cacheDir;
  cachePath;
  mapsPath;
  fingerprint;
  platform;
  entries = /* @__PURE__ */ new Map();
  dirMtimes = /* @__PURE__ */ new Map();
  validDirs = /* @__PURE__ */ new Set();
  maps = /* @__PURE__ */ new Map();
  mapsLoaded = false;
  dirty = false;
  mapsDirty = false;
  writeInFlight = false;
  flushGen = 0;
  pendingWrite = null;
  stats = { hits: 0, misses: 0 };
  constructor(params) {
    this.enabled = isDevDiskCacheEnabled();
    this.platform = params.options.platform;
    this.cacheDir = params.options.cacheDir;
    this.fingerprint = computeDevCacheFingerprint(params);
    this.cachePath = join(this.cacheDir, `dev-cjs-${this.platform}-${this.fingerprint}.v8`);
    this.mapsPath = join(this.cacheDir, `dev-cjs-${this.platform}-${this.fingerprint}.maps.v8`);
    if (this.enabled && !params.options.resetCache) {
      this.load();
    } else {
      this.mapsLoaded = true;
    }
  }
  get hitCount() {
    return this.stats.hits;
  }
  get missCount() {
    return this.stats.misses;
  }
  load() {
    if (!existsSync(this.cachePath)) {
      this.mapsLoaded = true;
      return;
    }
    try {
      const parsed = deserialize(readFileSync(this.cachePath));
      if (parsed.version === DEV_CACHE_SCHEMA_VERSION && parsed.fingerprint === this.fingerprint && parsed.entries instanceof Map) {
        this.entries = parsed.entries;
        if (parsed.dirMtimes instanceof Map) {
          for (const [dir, savedMtime] of parsed.dirMtimes) {
            try {
              const cur = statSync(dir).mtimeMs;
              if (cur === savedMtime) {
                this.dirMtimes.set(dir, savedMtime);
                this.validDirs.add(dir);
              } else {
                this.dirMtimes.set(dir, cur);
                this.dirty = true;
              }
            } catch {
              this.dirty = true;
            }
          }
        }
      } else {
        this.mapsLoaded = true;
      }
    } catch {
      this.entries.clear();
      this.dirMtimes.clear();
      this.validDirs.clear();
      this.mapsLoaded = true;
    }
  }
  isDirUnchanged(dir) {
    return this.validDirs.has(dir);
  }
  recordDir(dir) {
    if (!this.enabled || this.dirMtimes.has(dir)) return;
    try {
      const mtime = statSync(dir).mtimeMs;
      this.dirMtimes.set(dir, mtime);
      this.validDirs.add(dir);
      this.dirty = true;
    } catch {
    }
  }
  invalidateDirs() {
    this.validDirs.clear();
    this.dirMtimes.clear();
    this.dirty = true;
  }
  ensureMapsLoaded() {
    if (this.mapsLoaded) return;
    this.mapsLoaded = true;
    if (!existsSync(this.mapsPath)) return;
    try {
      const parsed = deserialize(readFileSync(this.mapsPath));
      if (parsed.version === DEV_CACHE_SCHEMA_VERSION && parsed.fingerprint === this.fingerprint && parsed.maps instanceof Map) {
        for (const [id, map] of parsed.maps) {
          if (!this.maps.has(id)) this.maps.set(id, map);
        }
      }
    } catch {
    }
  }
  /** Lazily loads source maps sidecar only when `/index.bundle.map` or `/symbolicate` needs them. */
  getRawMap(id) {
    if (!this.enabled) return null;
    const mem = this.maps.get(id);
    if (mem) return mem;
    if (!this.mapsLoaded) {
      this.ensureMapsLoaded();
      return this.maps.get(id) ?? null;
    }
    return null;
  }
  /** Fast stat-based lookup: zero `readFileSync` when `(mtimeMs, size)` match. */
  getByStat(id, mtimeMs, size) {
    if (!this.enabled) return void 0;
    const entry = this.entries.get(id);
    if (entry && entry.mtimeMs === mtimeMs && entry.size === size) {
      this.stats.hits++;
      return entry;
    }
    return void 0;
  }
  /** Content-hash fallback when mtime drifted (e.g. git checkout) or a custom `load` hook ran. */
  getByHash(id, hash, mtimeMs, size) {
    if (!this.enabled) return void 0;
    const entry = this.entries.get(id);
    if (entry && entry.hash === hash) {
      if (entry.mtimeMs !== mtimeMs || entry.size !== size) {
        entry.mtimeMs = mtimeMs;
        entry.size = size;
        this.dirty = true;
      }
      this.stats.hits++;
      return entry;
    }
    this.stats.misses++;
    return void 0;
  }
  set(id, entry, rawMap) {
    if (!this.enabled) return;
    this.entries.set(id, entry);
    this.dirty = true;
    if (rawMap) {
      this.maps.set(id, rawMap);
      this.mapsDirty = true;
    } else if (this.maps.delete(id)) {
      this.mapsDirty = true;
    }
  }
  delete(id) {
    if (this.entries.delete(id)) {
      this.dirty = true;
    }
    if (this.maps.delete(id)) {
      this.mapsDirty = true;
    }
  }
  serializeEntries() {
    const payload = {
      version: DEV_CACHE_SCHEMA_VERSION,
      fingerprint: this.fingerprint,
      entries: this.entries,
      dirMtimes: this.dirMtimes
    };
    return serialize(payload);
  }
  serializeMaps() {
    this.ensureMapsLoaded();
    const payload = {
      version: DEV_CACHE_SCHEMA_VERSION,
      fingerprint: this.fingerprint,
      maps: this.maps
    };
    return serialize(payload);
  }
  pruneStaleFiles() {
    try {
      const prefix = `dev-cjs-${this.platform}-`;
      const keepEntries = `dev-cjs-${this.platform}-${this.fingerprint}.v8`;
      const keepMaps = `dev-cjs-${this.platform}-${this.fingerprint}.maps.v8`;
      for (const name of readdirSync(this.cacheDir)) {
        if (name.startsWith(prefix) && (name.endsWith(".v8") || name.endsWith(".json") || name.endsWith(".tmp")) && name !== keepEntries && name !== keepMaps) {
          rmSync(join(this.cacheDir, name), { force: true });
        }
      }
    } catch {
    }
  }
  /** Non-blocking atomic persist after a bundle completes. */
  scheduleFlush() {
    if (!this.enabled || !this.dirty && !this.mapsDirty) return;
    const writeEntries = this.dirty;
    const writeMaps = this.mapsDirty;
    const gen = ++this.flushGen;
    this.dirty = false;
    this.mapsDirty = false;
    this.writeInFlight = true;
    const entriesBuf = writeEntries ? this.serializeEntries() : null;
    const mapsBuf = writeMaps ? this.serializeMaps() : null;
    const stamp = `${process.pid}.${gen}`;
    const run = async () => {
      if (gen !== this.flushGen) return;
      try {
        mkdirSync(dirname(this.cachePath), { recursive: true });
        if (entriesBuf) {
          const tmp = `${this.cachePath}.${stamp}.tmp`;
          await writeFile(tmp, entriesBuf);
          if (gen !== this.flushGen) {
            rmSync(tmp, { force: true });
            return;
          }
          renameSync(tmp, this.cachePath);
        }
        if (mapsBuf) {
          const tmp = `${this.mapsPath}.${stamp}.tmp`;
          await writeFile(tmp, mapsBuf);
          if (gen !== this.flushGen) {
            rmSync(tmp, { force: true });
            return;
          }
          renameSync(tmp, this.mapsPath);
        }
        this.pruneStaleFiles();
      } catch {
      } finally {
        if (gen === this.flushGen) this.writeInFlight = false;
      }
    };
    const next = (this.pendingWrite ?? Promise.resolve()).then(run);
    this.pendingWrite = next;
  }
  /** Synchronous atomic persist used on server shutdown so no cache update is lost. */
  flushSync() {
    if (!this.enabled || !this.dirty && !this.mapsDirty && !this.writeInFlight) return;
    const writeEntries = this.dirty || this.writeInFlight;
    const writeMaps = this.mapsDirty || this.writeInFlight;
    this.flushGen++;
    this.dirty = false;
    this.mapsDirty = false;
    try {
      mkdirSync(dirname(this.cachePath), { recursive: true });
      if (writeEntries) {
        const tmp = `${this.cachePath}.${process.pid}.sync.tmp`;
        writeFileSync(tmp, this.serializeEntries());
        renameSync(tmp, this.cachePath);
      }
      if (writeMaps) {
        const tmp = `${this.mapsPath}.${process.pid}.sync.tmp`;
        writeFileSync(tmp, this.serializeMaps());
        renameSync(tmp, this.mapsPath);
      }
      this.pruneStaleFiles();
      this.writeInFlight = false;
    } catch {
    }
  }
};

// src/core/oxc.ts
import { createRequire } from "node:module";
import { join as join2 } from "node:path";
import { parse as babelParse } from "@babel/parser";
import { transformSync as esbuildTransformSync } from "esbuild";
var cachedOxc;
function tryLoadOxcFrom(anchor) {
  try {
    const mod = createRequire(anchor)("rolldown/experimental");
    if (typeof mod.parseSync === "function" && typeof mod.transformSync === "function") {
      return mod;
    }
  } catch {
  }
  return null;
}
function loadOxc(projectRoot) {
  if (cachedOxc !== void 0) return cachedOxc;
  if (projectRoot) {
    const pkgAnchor = join2(projectRoot, "package.json");
    const direct = tryLoadOxcFrom(pkgAnchor);
    if (direct) {
      cachedOxc = direct;
      return direct;
    }
    try {
      const vitePkg = createRequire(pkgAnchor).resolve("vite/package.json");
      const fromVite = tryLoadOxcFrom(vitePkg);
      if (fromVite) {
        cachedOxc = fromVite;
        return fromVite;
      }
    } catch {
    }
  }
  const fromSelf = tryLoadOxcFrom(import.meta.url);
  if (fromSelf) {
    cachedOxc = fromSelf;
    return fromSelf;
  }
  try {
    const vitePkg = createRequire(import.meta.url).resolve("vite/package.json");
    const fromSelfVite = tryLoadOxcFrom(vitePkg);
    if (fromSelfVite) {
      cachedOxc = fromSelfVite;
      return fromSelfVite;
    }
  } catch {
  }
  cachedOxc = null;
  return null;
}
function inferOxcLang(filename) {
  const clean = (filename.split("?")[0] ?? filename).toLowerCase();
  if (clean.endsWith(".tsx")) return "tsx";
  if (clean.endsWith(".ts") || clean.endsWith(".mts") || clean.endsWith(".cts")) return "ts";
  return "jsx";
}
function parseAstSync(code, filename, opts = {}) {
  const lang = opts.lang ?? inferOxcLang(filename);
  const sourceType = opts.sourceType ?? "module";
  const oxc = loadOxc(opts.projectRoot);
  if (oxc) {
    try {
      const res = oxc.parseSync(filename, code, { lang, sourceType });
      if (res.errors.length === 0) return { program: res.program, engine: "oxc" };
    } catch {
    }
  }
  const isTs = lang === "ts" || lang === "tsx";
  const plugins = [
    ...isTs ? ["typescript"] : [],
    ...lang === "jsx" || lang === "tsx" ? ["jsx"] : [],
    "decorators-legacy",
    "importAttributes"
  ];
  try {
    const parsed = babelParse(code, {
      sourceType,
      allowReturnOutsideFunction: opts.allowReturnOutsideFunction,
      plugins
    });
    return { program: parsed.program, engine: "babel" };
  } catch (error) {
    if (opts.strict) throw error;
    return null;
  }
}
var SKIP_WALK_KEYS = /* @__PURE__ */ new Set([
  "type",
  "start",
  "end",
  "loc",
  "range",
  "raw",
  "extra",
  "comments",
  "tokens",
  "leadingComments",
  "trailingComments",
  "innerComments"
]);
var TYPE_ANNOTATION_KEYS = /* @__PURE__ */ new Set(["typeAnnotation", "returnType", "typeParameters", "typeArguments"]);
var TS_EXPR_WRAPPERS = /* @__PURE__ */ new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSTypeAssertion",
  "TSInstantiationExpression"
]);
var MAX_AST_WALK_STEPS = 2e6;
function pushAstChildren(node, skipTypes, push) {
  const keys = Object.keys(node);
  for (let k = keys.length - 1; k >= 0; k--) {
    const key = keys[k];
    if (key === void 0 || SKIP_WALK_KEYS.has(key) || skipTypes && TYPE_ANNOTATION_KEYS.has(key)) continue;
    const val = node[key];
    if (!val || typeof val !== "object") continue;
    if (Array.isArray(val)) {
      for (let i = val.length - 1; i >= 0; i--) {
        const item = val[i];
        if (item && typeof item === "object" && typeof item.type === "string") {
          push(item);
        }
      }
    } else if (typeof val.type === "string") {
      push(val);
    }
  }
}
function walkAst(root, visit) {
  const stack = [root];
  for (let steps = 0, node = stack.pop(); node && steps < MAX_AST_WALK_STEPS; steps++, node = stack.pop()) {
    if (visit(node) === false) continue;
    pushAstChildren(node, false, (child) => stack.push(child));
  }
}
function readStringLiteral(node) {
  if (!node) return null;
  if ((node.type === "StringLiteral" || node.type === "Literal") && typeof node.value === "string") {
    return node.value;
  }
  return null;
}
function isObjectPropertyNode(node) {
  if (!node) return false;
  return node.type === "ObjectProperty" || node.type === "Property" && node.kind === "init";
}
function readKeyName(node) {
  if (!node) return null;
  if (node.type === "Identifier" && typeof node.name === "string") return node.name;
  return readStringLiteral(node);
}
function stripTypeScriptFast(id, code, projectRoot) {
  const isTsx = id.endsWith(".tsx");
  const oxc = loadOxc(projectRoot);
  if (oxc) {
    try {
      const res = oxc.transformSync(id, code, {
        lang: isTsx ? "tsx" : "ts",
        jsx: "preserve",
        target: "es2022",
        sourcemap: true,
        tsconfig: false
      });
      if (res.errors.length === 0) return { code: res.code, map: res.map ?? void 0 };
    } catch {
    }
  }
  const stripped = esbuildTransformSync(code, {
    loader: isTsx ? "tsx" : "ts",
    jsx: "preserve",
    target: "es2022",
    sourcemap: "external",
    sourcefile: id
  });
  return { code: stripped.code, map: stripped.map };
}
function transformReactFastRefreshOxc(id, code, options) {
  const oxc = loadOxc(options.projectRoot);
  if (!oxc) return null;
  try {
    const res = oxc.transformSync(id, code, {
      lang: inferOxcLang(id),
      target: "es2022",
      sourcemap: true,
      tsconfig: false,
      jsx: {
        runtime: "automatic",
        development: false,
        refresh: options.refresh
      }
    });
    if (res.errors.length === 0) {
      return { code: res.code, map: res.map ?? null };
    }
  } catch {
  }
  return null;
}
function lowerAsyncGeneratorsOxc(id, code, projectRoot) {
  const oxc = loadOxc(projectRoot);
  if (!oxc) return null;
  try {
    const res = oxc.transformSync(id, code, {
      lang: inferOxcLang(id),
      jsx: "preserve",
      target: "es2017",
      sourcemap: true,
      tsconfig: false
    });
    if (res.errors.length === 0) return { code: res.code, map: res.map ?? null };
  } catch {
  }
  return null;
}
var LOOP_NODES = /* @__PURE__ */ new Set(["ForStatement", "ForInStatement", "ForOfStatement", "WhileStatement", "DoWhileStatement"]);
var FUNCTION_NODES = /* @__PURE__ */ new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "ObjectMethod",
  "ClassMethod"
]);
function collectPatternNames(pattern, out) {
  if (!pattern) return;
  const stack = [pattern];
  for (let steps = 0, cur = stack.pop(); cur && steps < 4096; steps++, cur = stack.pop()) {
    if (cur.type === "Identifier" && typeof cur.name === "string") {
      out.add(cur.name);
    } else if (cur.type === "AssignmentPattern" && cur.left && typeof cur.left === "object") {
      stack.push(cur.left);
    } else if (cur.type === "RestElement" && cur.argument && typeof cur.argument === "object") {
      stack.push(cur.argument);
    } else if (cur.type === "ArrayPattern" && Array.isArray(cur.elements)) {
      for (const el of cur.elements) {
        if (el && typeof el === "object") stack.push(el);
      }
    } else if (cur.type === "ObjectPattern" && Array.isArray(cur.properties)) {
      for (const prop of cur.properties) {
        if (!prop || typeof prop !== "object") continue;
        const p = prop;
        if (p.type === "RestElement" && p.argument) stack.push(p.argument);
        else if (p.value && typeof p.value === "object") stack.push(p.value);
      }
    }
  }
}
function collectLoopLexicalNames(loop) {
  const names = /* @__PURE__ */ new Set();
  const addDecl = (decl) => {
    if (!decl || decl.type !== "VariableDeclaration" || decl.kind === "var") return;
    if (!Array.isArray(decl.declarations)) return;
    for (const d of decl.declarations) {
      if (d && typeof d === "object") collectPatternNames(d.id, names);
    }
  };
  if (loop.type === "ForStatement") addDecl(loop.init);
  else if (loop.type === "ForInStatement" || loop.type === "ForOfStatement") addDecl(loop.left);
  const body = loop.body;
  if (body) {
    walkAst(body, (node) => {
      if (FUNCTION_NODES.has(node.type) || node.type === "StaticBlock") return false;
      if (node.type === "VariableDeclaration" && node.kind !== "var") addDecl(node);
      else if (node.type === "CatchClause" && node.param && typeof node.param === "object") {
        collectPatternNames(node.param, names);
      }
      return void 0;
    });
  }
  return names;
}
function closureCapturesAny(fnNode, targets) {
  const shadowed = /* @__PURE__ */ new Set();
  const params = Array.isArray(fnNode.params) ? fnNode.params : [];
  for (const param of params) {
    if (param && typeof param === "object") {
      if (param.type === "AssignmentPattern" && param.right && typeof param.right === "object") {
        if (subtreeReferencesAny(param.right, targets, shadowed)) return true;
      }
      collectPatternNames(param, shadowed);
    }
  }
  const body = fnNode.body;
  if (!body) return false;
  return subtreeReferencesAny(body, targets, shadowed);
}
function pushPatternExpressions(pattern, shadowed, out) {
  const work = [pattern];
  for (let steps = 0; work.length > 0 && steps < 4096; steps++) {
    const cur = work.pop();
    if (cur.type === "AssignmentPattern") {
      if (cur.right && typeof cur.right === "object") out.push({ node: cur.right, shadowed });
      if (cur.left && typeof cur.left === "object") work.push(cur.left);
    } else if (cur.type === "ArrayPattern" && Array.isArray(cur.elements)) {
      for (const el of cur.elements) if (el && typeof el === "object") work.push(el);
    } else if (cur.type === "ObjectPattern" && Array.isArray(cur.properties)) {
      for (const prop of cur.properties) {
        if (!prop || typeof prop !== "object") continue;
        const p = prop;
        if (p.computed && p.key && typeof p.key === "object") out.push({ node: p.key, shadowed });
        if (p.value && typeof p.value === "object") work.push(p.value);
      }
    }
  }
}
function subtreeReferencesAny(root, targets, initialShadowed) {
  const stack = [{ node: root, shadowed: initialShadowed }];
  for (let steps = 0, frame = stack.pop(); frame && steps < MAX_AST_WALK_STEPS; steps++, frame = stack.pop()) {
    const { node, shadowed } = frame;
    const t = node.type;
    if (t.startsWith("TS") && !TS_EXPR_WRAPPERS.has(t)) continue;
    if (t === "Identifier") {
      const name = node.name;
      if (name === "eval") return true;
      if (targets.has(name) && !shadowed.has(name)) return true;
      continue;
    }
    if (t === "MemberExpression") {
      if (node.object && typeof node.object === "object") stack.push({ node: node.object, shadowed });
      if (node.computed && node.property && typeof node.property === "object") {
        stack.push({ node: node.property, shadowed });
      }
      continue;
    }
    if (t === "Property" || t === "ObjectProperty" || t === "MethodDefinition" || t === "PropertyDefinition" || t === "ClassProperty") {
      if (node.computed && node.key && typeof node.key === "object")
        stack.push({ node: node.key, shadowed });
      if (node.value && typeof node.value === "object") stack.push({ node: node.value, shadowed });
      continue;
    }
    if (t === "VariableDeclarator") {
      if (node.init && typeof node.init === "object") stack.push({ node: node.init, shadowed });
      if (node.id && typeof node.id === "object" && node.id.type !== "Identifier") {
        pushPatternExpressions(node.id, shadowed, stack);
      }
      continue;
    }
    if (t === "BreakStatement" || t === "ContinueStatement") continue;
    if (t === "LabeledStatement") {
      if (node.body && typeof node.body === "object") stack.push({ node: node.body, shadowed });
      continue;
    }
    if (FUNCTION_NODES.has(t)) {
      const innerShadowed = new Set(shadowed);
      if (node.computed && node.key && typeof node.key === "object")
        stack.push({ node: node.key, shadowed });
      const params = Array.isArray(node.params) ? node.params : [];
      for (const p of params) {
        if (!p || typeof p !== "object") continue;
        if (p.type === "AssignmentPattern" && p.right && typeof p.right === "object") {
          stack.push({ node: p.right, shadowed: new Set(innerShadowed) });
        }
        collectPatternNames(p, innerShadowed);
      }
      if (node.body && typeof node.body === "object")
        stack.push({ node: node.body, shadowed: innerShadowed });
      continue;
    }
    if (TS_EXPR_WRAPPERS.has(t)) {
      if (node.expression && typeof node.expression === "object")
        stack.push({ node: node.expression, shadowed });
      continue;
    }
    pushAstChildren(node, true, (child) => stack.push({ node: child, shadowed }));
  }
  return false;
}
var FAST_LOOP_RE = /\b(?:for|while|do)\b/;
var FAST_LEXICAL_RE = /\b(?:let|const|using)\b/;
var FAST_CLOSURE_RE = /=>|\bfunction\b|\bclass\b|\b(?:get|set)\s+[\w$[\]]+\s*\(|[{,]\s*(?:async\s+)?\*?\s*(?!if\b|for\b|while\b|switch\b|catch\b|with\b)(?:[\w$]+|\[[^\]]+\])\s*\([^)]*\)\s*\{/;
function hasCandidateLoopClosure(code) {
  const len = code.length;
  const isIdent = (c) => c >= 48 && c <= 57 || c >= 65 && c <= 90 || c >= 97 && c <= 122 || c === 95 || c === 36;
  const skipWsAndComments = (pos) => {
    let p = pos;
    while (p < len) {
      const c = code.charCodeAt(p);
      if (c === 32 || c === 9 || c === 10 || c === 13) {
        p++;
        continue;
      }
      if (c === 47 && code.charCodeAt(p + 1) === 47) {
        p += 2;
        while (p < len && code.charCodeAt(p) !== 10) p++;
        continue;
      }
      if (c === 47 && code.charCodeAt(p + 1) === 42) {
        p += 2;
        while (p + 1 < len && !(code.charCodeAt(p) === 42 && code.charCodeAt(p + 1) === 47)) p++;
        p += 2;
        continue;
      }
      break;
    }
    return p;
  };
  let unclosedQuote = false;
  const skipString = (pos) => {
    const q = code.charCodeAt(pos);
    let p = pos + 1;
    while (p < len) {
      const c = code.charCodeAt(p);
      if (c === 92) {
        p += 2;
        continue;
      }
      if (c === q) return p + 1;
      if (q !== 96 && (c === 10 || c === 13)) return pos + 1;
      p++;
    }
    unclosedQuote = true;
    return len;
  };
  const skipRegexIfStarts = (pos) => {
    let back = pos - 1;
    while (back >= 0 && (code.charCodeAt(back) === 32 || code.charCodeAt(back) === 9)) back--;
    if (back >= 0) {
      const prev = code.charCodeAt(back);
      if (prev === 41 || prev === 93 || prev === 125) return -1;
      if (isIdent(prev)) {
        let start = back;
        while (start > 0 && isIdent(code.charCodeAt(start - 1))) start--;
        const word = code.slice(start, back + 1);
        if (word !== "return" && word !== "case" && word !== "throw" && word !== "in" && word !== "of" && word !== "typeof" && word !== "void" && word !== "delete" && word !== "yield" && word !== "await" && word !== "else" && word !== "do" && word !== "new")
          return -1;
      }
    }
    let p = pos + 1;
    let inClass = false;
    while (p < len) {
      const c = code.charCodeAt(p);
      if (c === 10 || c === 13) return -1;
      if (c === 92) {
        p += 2;
        continue;
      }
      if (c === 91) inClass = true;
      else if (c === 93) inClass = false;
      else if (c === 47 && !inClass) return p + 1;
      p++;
    }
    return -1;
  };
  const skipSlash = (pos) => {
    const next = code.charCodeAt(pos + 1);
    if (next === 47 || next === 42) return skipWsAndComments(pos);
    return skipRegexIfStarts(pos);
  };
  const skipBalanced = (pos, open, close) => {
    let p = pos + 1;
    let depth = 1;
    while (p < len && depth > 0) {
      const c = code.charCodeAt(p);
      if (c === 34 || c === 39 || c === 96) {
        p = skipString(p);
        continue;
      }
      if (c === 47) {
        const end = skipSlash(p);
        if (end > p) {
          p = end;
          continue;
        }
      }
      if (c === open) depth++;
      else if (c === close) depth--;
      p++;
    }
    return p;
  };
  const scanLoopEnd = (bodyStart) => {
    const p = skipWsAndComments(bodyStart);
    if (p >= len) return len;
    if (code.charCodeAt(p) === 123) return skipBalanced(p, 123, 125);
    let q = p;
    let paren = 0;
    let brace = 0;
    while (q < len) {
      const c = code.charCodeAt(q);
      if (c === 34 || c === 39 || c === 96) {
        q = skipString(q);
        continue;
      }
      if (c === 47) {
        const end = skipSlash(q);
        if (end > q) {
          q = end;
          continue;
        }
      }
      if (c === 40) paren++;
      else if (c === 41 && paren > 0) paren--;
      else if (c === 123) brace++;
      else if (c === 125) {
        if (brace > 0) brace--;
        else return q;
      } else if (c === 59 && paren === 0 && brace === 0) return q + 1;
      q++;
    }
    return len;
  };
  let i = 0;
  while (i < len) {
    const c = code.charCodeAt(i);
    if (c === 34 || c === 39 || c === 96) {
      i = skipString(i);
      continue;
    }
    if (c === 47) {
      const end = skipSlash(i);
      if (end > i) {
        i = end;
        continue;
      }
    }
    const prev = i > 0 ? code.charCodeAt(i - 1) : 0;
    if (!isIdent(prev) && prev !== 46) {
      let kwLen = 0;
      let hasHeader = false;
      if (c === 102 && code.startsWith("for", i) && !isIdent(code.charCodeAt(i + 3))) {
        kwLen = 3;
        hasHeader = true;
      } else if (c === 119 && code.startsWith("while", i) && !isIdent(code.charCodeAt(i + 5))) {
        kwLen = 5;
        hasHeader = true;
      } else if (c === 100 && code.startsWith("do", i) && !isIdent(code.charCodeAt(i + 2))) {
        kwLen = 2;
      }
      if (kwLen > 0) {
        let p = skipWsAndComments(i + kwLen);
        if (kwLen === 3 && code.startsWith("await", p) && !isIdent(code.charCodeAt(p + 5))) {
          p = skipWsAndComments(p + 5);
        }
        let bodyStart = p;
        let headerSlice = "";
        if (hasHeader) {
          if (code.charCodeAt(p) !== 40) {
            i += kwLen;
            continue;
          }
          const headerEnd = skipBalanced(p, 40, 41);
          headerSlice = code.slice(p, headerEnd);
          bodyStart = headerEnd;
        }
        const bodyEnd = scanLoopEnd(bodyStart);
        const bodySlice = code.slice(bodyStart, bodyEnd);
        const hasLex = FAST_LEXICAL_RE.test(headerSlice) || FAST_LEXICAL_RE.test(bodySlice) || /\bcatch\s*\(/.test(bodySlice);
        const hasClos = FAST_CLOSURE_RE.test(headerSlice) || FAST_CLOSURE_RE.test(bodySlice);
        if (hasLex && hasClos) return true;
        i += kwLen;
        continue;
      }
    }
    i++;
  }
  return unclosedQuote;
}
function needsLoopBlockScoping(code, filename = "module.js", projectRoot) {
  if (!FAST_LOOP_RE.test(code) || !FAST_LEXICAL_RE.test(code) && !/\bcatch\s*\(/.test(code) || !FAST_CLOSURE_RE.test(code)) {
    return false;
  }
  if (!hasCandidateLoopClosure(code)) return false;
  const parsed = parseAstSync(code, filename, {
    sourceType: "unambiguous",
    allowReturnOutsideFunction: true,
    projectRoot
  });
  if (!parsed) return true;
  const emptyVars = /* @__PURE__ */ new Set();
  const stack = [{ node: parsed.program, activeLoopVars: emptyVars }];
  for (let steps = 0, frame = stack.pop(); frame && steps < MAX_AST_WALK_STEPS; steps++, frame = stack.pop()) {
    const { node, activeLoopVars } = frame;
    const t = node.type;
    if (LOOP_NODES.has(t)) {
      const ownVars = collectLoopLexicalNames(node);
      let combined = activeLoopVars;
      if (ownVars.size > 0) {
        if (activeLoopVars.size === 0) combined = ownVars;
        else {
          const merged = new Set(activeLoopVars);
          for (const v of ownVars) merged.add(v);
          combined = merged;
        }
      }
      for (const field of ["init", "left", "right", "test", "update", "body"]) {
        const child = node[field];
        if (child && typeof child === "object" && typeof child.type === "string") {
          stack.push({ node: child, activeLoopVars: combined });
        }
      }
      continue;
    }
    if (FUNCTION_NODES.has(t)) {
      if (activeLoopVars.size > 0 && closureCapturesAny(node, activeLoopVars)) return true;
      if (node.body && typeof node.body === "object")
        stack.push({ node: node.body, activeLoopVars: emptyVars });
      continue;
    }
    pushAstChildren(node, true, (child) => stack.push({ node: child, activeLoopVars }));
  }
  return false;
}

// src/core/package-root.ts
import { existsSync as existsSync2 } from "node:fs";
import { dirname as dirname2, join as join3, resolve as resolve2 } from "node:path";
import { fileURLToPath } from "node:url";
function findPackageRoot(startDir) {
  let dir = startDir;
  for (let i = 0; i < 6; i++) {
    if (existsSync2(join3(dir, "package.json"))) return dir;
    const parent = dirname2(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return startDir;
}
var here = typeof import.meta.dirname === "string" ? import.meta.dirname : dirname2(fileURLToPath(import.meta.url));
var packageRoot = findPackageRoot(here);
function packageFile(relPath) {
  return resolve2(packageRoot, relPath);
}

// src/core/analysis-cache.ts
function toolVersion() {
  const { version } = JSON.parse(readFileSync2(packageFile("package.json"), "utf8"));
  return `${version}:${statSync2(fileURLToPath2(import.meta.url)).mtimeMs}`;
}
var AnalysisCache = class {
  file;
  version = toolVersion();
  previous = /* @__PURE__ */ new Map();
  current = /* @__PURE__ */ new Map();
  isDirty = false;
  constructor(cacheDir, platform, canRead) {
    this.file = join4(cacheDir, `analysis-${platform}.v8`);
    if (!canRead) return;
    try {
      const saved = deserialize2(readFileSync2(this.file));
      if (saved.version === this.version && saved.results instanceof Map) this.previous = saved.results;
    } catch {
    }
  }
  get(key, analyze) {
    if (this.current.has(key)) return this.current.get(key);
    const isKnown = this.previous.has(key);
    const result = isKnown ? this.previous.get(key) : analyze();
    if (!isKnown) this.isDirty = true;
    this.current.set(key, result);
    return result;
  }
  /** Keeps only the results this build used. */
  save() {
    if (!this.isDirty && this.current.size === this.previous.size) return;
    try {
      mkdirSync2(join4(this.file, ".."), { recursive: true });
      const temporary = `${this.file}.${process.pid}.tmp`;
      writeFileSync2(temporary, serialize2({ version: this.version, results: this.current }));
      renameSync2(temporary, this.file);
    } catch {
    }
  }
};
var caches = /* @__PURE__ */ new WeakMap();
function cachedAnalysis(options, inputs, code, id, analyze) {
  if (options.dev || !isDevDiskCacheEnabled()) return analyze();
  let cache = caches.get(options);
  if (!cache) {
    cache = new AnalysisCache(options.cacheDir, options.platform, !options.resetCache);
    caches.set(options, cache);
  }
  return cache.get(`${inputs}:${inferOxcLang(id)}:${hashContent(code)}`, analyze);
}
function saveAnalysisCache(options) {
  caches.get(options)?.save();
}

// src/core/assets.ts
import { createHash as createHash2, randomUUID } from "node:crypto";
import { copyFileSync, existsSync as existsSync3, mkdirSync as mkdirSync3, readdirSync as readdirSync2, readFileSync as readFileSync3, rmSync as rmSync2, writeFileSync as writeFileSync3 } from "node:fs";
import { basename, dirname as dirname3, extname, join as join5, relative, resolve as resolve3, sep } from "node:path";
var DEFAULT_ASSET_EXTENSIONS = /* @__PURE__ */ new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".bmp",
  ".svg",
  ".avif",
  ".ico",
  ".psd",
  ".heic",
  ".heif",
  ".xml",
  ".ttf",
  ".otf",
  ".woff",
  ".woff2",
  ".mp3",
  ".wav",
  ".m4a",
  ".aac",
  ".ogg",
  ".flac",
  ".aiff",
  ".caf",
  ".mp4",
  ".mov",
  ".m4v",
  ".webm",
  ".mpeg",
  ".mpg",
  ".pdf",
  ".html",
  ".yaml",
  ".yml",
  ".zip",
  ".lottie",
  ".riv",
  ".db",
  ".sqlite",
  ".wasm"
]);
var SIZED_IMAGE_EXTENSIONS = /* @__PURE__ */ new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".bmp",
  ".gif",
  ".webp",
  ".psd",
  ".svg"
]);
var DRAWABLE_EXTENSIONS = /* @__PURE__ */ new Set([
  ".gif",
  ".heic",
  ".heif",
  ".jpeg",
  ".jpg",
  ".ktx",
  ".png",
  ".webp",
  ".xml"
]);
var ANDROID_SCALE_DIRS = {
  0.75: "drawable-ldpi",
  1: "drawable-mdpi",
  1.5: "drawable-hdpi",
  2: "drawable-xhdpi",
  3: "drawable-xxhdpi",
  4: "drawable-xxxhdpi"
};
function createAssetExtensionSet(extra = []) {
  if (extra.length === 0) return DEFAULT_ASSET_EXTENSIONS;
  const set = new Set(DEFAULT_ASSET_EXTENSIONS);
  for (const entry of extra) {
    const clean = `.${entry.toLowerCase().replace(/^!?\.?/, "")}`;
    if (entry.startsWith("!")) set.delete(clean);
    else set.add(clean);
  }
  return set;
}
function isAssetPath(filePath, extensions = DEFAULT_ASSET_EXTENSIONS) {
  if (/\.svg\?(?!url)/i.test(filePath)) return false;
  const clean = filePath.split("?")[0] ?? filePath;
  return extensions.has(extname(clean).toLowerCase());
}
function readImageDimensions(buffer, ext) {
  if (!SIZED_IMAGE_EXTENSIONS.has(ext.toLowerCase())) return void 0;
  if (buffer.length >= 24 && buffer.readUInt32BE(0) === 2303741511) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.length >= 10 && buffer.toString("ascii", 0, 3) === "GIF") {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
  }
  if (buffer.length >= 4 && buffer[0] === 255 && buffer[1] === 216) {
    let offset = 2;
    while (offset + 8 < buffer.length) {
      if (buffer[offset] !== 255) {
        offset++;
        continue;
      }
      const marker = buffer[offset + 1];
      if (marker === void 0 || marker === 217 || marker === 218) break;
      const length = buffer.readUInt16BE(offset + 2);
      if (length < 2) break;
      if (marker >= 192 && marker <= 195 || marker >= 197 && marker <= 199 || marker >= 201 && marker <= 203 || marker >= 205 && marker <= 207) {
        if (offset + 9 <= buffer.length) {
          return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
        }
      }
      offset += 2 + length;
    }
  }
  if (buffer.length >= 30 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    const chunk = buffer.toString("ascii", 12, 16);
    if (chunk === "VP8 ") return { width: buffer.readUInt16LE(26) & 16383, height: buffer.readUInt16LE(28) & 16383 };
    if (chunk === "VP8L") {
      const bits = buffer.readUInt32LE(21);
      return { width: (bits & 16383) + 1, height: (bits >> 14 & 16383) + 1 };
    }
    if (chunk === "VP8X") {
      return {
        width: 1 + ((buffer[24] ?? 0) | (buffer[25] ?? 0) << 8 | (buffer[26] ?? 0) << 16),
        height: 1 + ((buffer[27] ?? 0) | (buffer[28] ?? 0) << 8 | (buffer[29] ?? 0) << 16)
      };
    }
  }
  if (buffer.length >= 26 && buffer.toString("ascii", 0, 2) === "BM") {
    return { width: buffer.readUInt32LE(18), height: Math.abs(buffer.readInt32LE(22)) };
  }
  if (buffer.length >= 22 && buffer.toString("ascii", 0, 4) === "8BPS") {
    return { width: buffer.readUInt32BE(18), height: buffer.readUInt32BE(14) };
  }
  return readSvgDimensions(buffer);
}
var SVG_UNIT_PX = {
  "": 1,
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  pt: 96 / 72,
  pc: 16,
  em: 16,
  ex: 8
};
function readSvgDimensions(buffer) {
  const root = /<svg(?=[\s>])(?:"[^"]*"|'[^']*'|[^>"'])*>/.exec(buffer.toString("utf8", 0, 64 * 1024))?.[0];
  if (!root) return void 0;
  const attribute = (name) => {
    const match = new RegExp(`(?<![\\w:-])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(root);
    return (match?.[1] ?? match?.[2])?.trim();
  };
  const length = (name) => {
    const [, value, unit = ""] = /^\+?([\d.]+(?:e[+-]?\d+)?)([a-z]*)$/i.exec(attribute(name) ?? "") ?? [];
    const factor = SVG_UNIT_PX[unit.toLowerCase()];
    return value && factor ? Math.round(Number(value) * factor) : void 0;
  };
  const width = length("width");
  const height = length("height");
  if (width && height) return { width, height };
  const [, , boxWidth = 0, boxHeight = 0] = (attribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  if (!(boxWidth > 0 && boxHeight > 0)) return void 0;
  if (width) return { width, height: Math.floor(width / (boxWidth / boxHeight)) };
  if (height) return { width: Math.floor(height * (boxWidth / boxHeight)), height };
  return { width: boxWidth, height: boxHeight };
}
var escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function discoverAsset(requestedPath, projectRoot, platform) {
  const abs = resolve3(requestedPath.split("?")[0] ?? requestedPath);
  const dir = dirname3(abs);
  if (!existsSync3(dir)) return void 0;
  const ext = extname(abs);
  const rawBase = basename(abs, ext);
  const baseName = rawBase.replace(/(?:@\d+(?:\.\d+)?x)?(?:\.(?:android|ios|native))?$/, "");
  const pattern = new RegExp(
    `^${escapeRegex(baseName)}(?:@(\\d+(?:\\.\\d+)?)x)?(?:\\.(android|ios|native))?${escapeRegex(ext)}$`
  );
  const variants = /* @__PURE__ */ new Map();
  for (const entry of readdirSync2(dir).sort()) {
    const match = pattern.exec(entry);
    if (!match) continue;
    const tag = match[2] ?? "";
    const variant2 = variants.get(tag) ?? [];
    variant2.push({ scale: match[1] ? Number(match[1]) : 1, file: join5(dir, entry) });
    variants.set(tag, variant2);
  }
  const variant = variants.get(platform) ?? variants.get("native") ?? variants.get("");
  if (!variant) return void 0;
  variant.sort((a, b) => a.scale - b.scale);
  const scales = variant.map((v) => v.scale);
  const files = variant.map((v) => v.file);
  const contents = files.map((file) => readFileSync3(file));
  const hasher = createHash2("md5");
  for (const bytes of contents) hasher.update(bytes);
  const fileHashes = contents.map((bytes) => createHash2("md5").update(bytes).digest("hex"));
  const dims = contents[0] && readImageDimensions(contents[0], ext);
  const width = dims && dims.width / (scales[0] ?? 1);
  const height = dims && dims.height / (scales[0] ?? 1);
  const relDir = relative(projectRoot, dir).split(sep).join("/");
  const encodedDir = relDir === "" ? "" : relDir.split("/").map((seg) => seg === ".." ? "_" : seg).join("/");
  const httpServerLocation = encodedDir ? `/assets/${encodedDir}` : "/assets";
  return {
    canonicalPath: join5(dir, `${baseName}${ext}`),
    name: baseName,
    type: ext.slice(1).toLowerCase(),
    httpServerLocation,
    scales,
    files,
    hash: hasher.digest("hex"),
    fileHashes,
    width,
    height
  };
}
function assetModuleSource(asset) {
  const descriptor = {
    __packager_asset: true,
    httpServerLocation: asset.httpServerLocation,
    scales: asset.scales,
    hash: asset.hash,
    name: asset.name,
    type: asset.type,
    fileHashes: asset.fileHashes
  };
  if (asset.width !== void 0) descriptor.width = asset.width;
  if (asset.height !== void 0) descriptor.height = asset.height;
  return `const AssetRegistry = require("react-native/asset-registry");
module.exports = AssetRegistry.registerAsset(${JSON.stringify(descriptor)});
`;
}
function androidResourceIdentifier(asset) {
  const basePath = asset.httpServerLocation.startsWith("/") ? asset.httpServerLocation.slice(1) : asset.httpServerLocation;
  return `${basePath}/${asset.name}`.toLowerCase().replace(/\//g, "_").replace(/([^a-z0-9_])/g, "").replace(/^(?:assets|assetsunstable_path)_/, "");
}
var IOS_CATALOG_SCALES = [1, 2, 3];
var MAX_IOS_CATALOG_SCALE = 3;
function filterPlatformAssetScales(platform, scales) {
  if (platform !== "ios") return [...scales];
  const allowed = scales.filter((scale) => IOS_CATALOG_SCALES.includes(scale));
  if (allowed.length > 0 || scales.length === 0) return allowed;
  const larger = scales.find((scale) => scale > MAX_IOS_CATALOG_SCALE);
  if (larger !== void 0) return [larger];
  const fallback = scales[scales.length - 1];
  return fallback !== void 0 ? [fallback] : [];
}
function createAndroidKeepXml(assets) {
  const entries = [];
  for (const asset of assets) {
    const prefix = DRAWABLE_EXTENSIONS.has(`.${asset.type}`) ? "drawable" : "raw";
    entries.push(`@${prefix}/${androidResourceIdentifier(asset)}`);
  }
  entries.sort();
  return `<resources xmlns:tools="http://schemas.android.com/tools" tools:keep="${entries.join(",")}" />`;
}
function isIosCatalogAsset(asset) {
  return asset.type === "png" || asset.type === "jpg" || asset.type === "jpeg";
}
function getIosCatalogRenditions(asset) {
  const renditions = [];
  for (const [i, scale] of asset.scales.entries()) {
    const src2 = asset.files[i];
    if (src2 && IOS_CATALOG_SCALES.includes(scale)) {
      renditions.push({ scale, src: src2 });
    }
  }
  if (renditions.length > 0) return renditions;
  const larger = asset.scales.findIndex((s) => s > MAX_IOS_CATALOG_SCALE);
  const fallback = larger >= 0 ? larger : asset.scales.length - 1;
  const fallbackScale = asset.scales[fallback];
  const src = asset.files[fallback];
  if (fallbackScale === void 0 || !src) return renditions;
  const clamped = Math.min(MAX_IOS_CATALOG_SCALE, Math.max(1, Math.ceil(fallbackScale)));
  renditions.push({ scale: clamped, src });
  return renditions;
}
function writeReleaseAssets(assets, destDir, platform, options) {
  const assetList = [...assets];
  const written = [];
  if (platform === "android") {
    if (assetList.length > 0) {
      const keepDir = join5(destDir, "raw");
      mkdirSync3(keepDir, { recursive: true });
      const keepPath = join5(keepDir, "keep.xml");
      writeFileSync3(keepPath, createAndroidKeepXml(assetList));
      written.push(keepPath);
    }
    for (const asset of assetList) {
      const isDrawable = DRAWABLE_EXTENSIONS.has(`.${asset.type}`);
      const resName = `${androidResourceIdentifier(asset)}.${asset.type}`;
      for (const [i, src] of asset.files.entries()) {
        const scale = asset.scales[i] ?? 1;
        const folder = isDrawable ? ANDROID_SCALE_DIRS[scale] ?? "drawable-mdpi" : "raw";
        const targetDir = join5(destDir, folder);
        mkdirSync3(targetDir, { recursive: true });
        const target = join5(targetDir, resName);
        copyFileSync(src, target);
        written.push(target);
      }
    }
    return written;
  }
  mkdirSync3(destDir, { recursive: true });
  let remaining = assetList;
  const catalogRoot = options?.assetCatalogDest;
  if (catalogRoot) {
    const catalogDir = catalogRoot.endsWith(".xcassets") ? catalogRoot : join5(catalogRoot, "RNAssets.xcassets");
    if (existsSync3(catalogDir)) {
      for (const entry of readdirSync2(catalogDir)) {
        if (entry.endsWith(".imageset")) {
          rmSync2(join5(catalogDir, entry), { recursive: true, force: true });
        }
      }
      remaining = [];
      for (const asset of assetList) {
        if (!isIosCatalogAsset(asset)) {
          remaining.push(asset);
          continue;
        }
        const baseId = androidResourceIdentifier(asset);
        const imageSetDir = join5(catalogDir, `${baseId}.imageset`);
        mkdirSync3(imageSetDir, { recursive: true });
        const renditions = getIosCatalogRenditions(asset);
        const images = [];
        for (const { scale, src } of renditions) {
          const suffix = scale === 1 ? "" : `@${scale}x`;
          const filename = `${baseId}${suffix}.${asset.type}`;
          const dest = join5(imageSetDir, filename);
          copyFileSync(src, dest);
          written.push(dest);
          images.push({ filename, idiom: "universal", scale: `${scale}x` });
        }
        const contentsPath = join5(imageSetDir, "Contents.json");
        writeFileSync3(contentsPath, JSON.stringify({ images, info: { author: "expo", version: 1 } }));
        written.push(contentsPath);
      }
    }
  }
  for (const asset of remaining) {
    const validScales = new Set(filterPlatformAssetScales("ios", asset.scales));
    const subDir = asset.httpServerLocation.replace(/^\//, "").replace(/\.\.\//g, "_");
    const targetDir = join5(destDir, subDir);
    mkdirSync3(targetDir, { recursive: true });
    for (const [i, src] of asset.files.entries()) {
      const scale = asset.scales[i] ?? 1;
      if (!validScales.has(scale)) continue;
      const suffix = scale === 1 ? "" : `@${scale}x`;
      const target = join5(targetDir, `${asset.name}${suffix}.${asset.type}`);
      copyFileSync(src, target);
      written.push(target);
    }
  }
  return written;
}
function createExpoUpdatesEmbeddedManifest(assets, platform) {
  const manifestAssets = [];
  for (const asset of assets) {
    const validScales = new Set(filterPlatformAssetScales(platform, asset.scales));
    for (const [i, packagerHash] of asset.fileHashes.entries()) {
      const scale = asset.scales[i] ?? 1;
      if (!validScales.has(scale)) continue;
      const base = {
        name: asset.name,
        type: asset.type,
        scale,
        packagerHash,
        subdirectory: asset.httpServerLocation
      };
      if (platform === "ios") {
        manifestAssets.push({
          ...base,
          nsBundleDir: asset.httpServerLocation.replace(/^\//, "").replace(/\.\.\//g, "_"),
          nsBundleFilename: scale === 1 ? asset.name : `${asset.name}@${scale}x`
        });
      } else {
        manifestAssets.push({
          ...base,
          scales: [...asset.scales],
          resourcesFilename: androidResourceIdentifier(asset),
          resourcesFolder: DRAWABLE_EXTENSIONS.has(`.${asset.type}`) ? "drawable" : "raw"
        });
      }
    }
  }
  return {
    id: randomUUID(),
    commitTime: Date.now(),
    assets: manifestAssets
  };
}

// src/core/files.ts
import { readdirSync as readdirSync3, realpathSync, statSync as statSync3 } from "node:fs";
import { basename as basename2, dirname as dirname4, join as join6 } from "node:path";
var realOr = (path) => {
  try {
    return typeof realpathSync.native === "function" ? realpathSync.native(path) : realpathSync(path);
  } catch {
    return path;
  }
};
var isFile = (p) => {
  try {
    return statSync3(p).isFile();
  } catch {
    return false;
  }
};
function platformExtensions({
  platform,
  sourceExtensions,
  adapter
}) {
  const all = /* @__PURE__ */ new Set([...sourceExtensions, ...adapter.extensions?.(platform) ?? [], ".mjs", ".cjs", ".mts"]);
  return [...all].flatMap((ext) => [`.${platform}${ext}`, `.native${ext}`, ext]);
}
function isFileExactCase(filePath, dirCache) {
  const dir = dirname4(filePath);
  const name = basename2(filePath);
  if (dirCache) {
    let entries = dirCache.get(dir);
    if (entries === void 0) {
      try {
        const map = /* @__PURE__ */ new Map();
        for (const dirent of readdirSync3(dir, { withFileTypes: true })) {
          map.set(dirent.name, dirent.isFile() ? "file" : dirent.isSymbolicLink() ? "link" : "other");
        }
        entries = map;
      } catch {
        entries = null;
      }
      dirCache.set(dir, entries);
    }
    if (entries === null) return false;
    const kind = entries.get(name);
    if (kind === void 0 || kind === "other") return false;
    if (kind === "file") return true;
    return isFile(filePath);
  }
  if (!isFile(filePath)) return false;
  try {
    return readdirSync3(dir).includes(name);
  } catch {
    return true;
  }
}
function resolveWithPlatformExtensions(basePath, extensions, importer, dirCache, realPathOf = realOr) {
  const importerReal = importer ? realPathOf(importer) : "";
  const isOk = (candidate) => isFileExactCase(candidate, dirCache) && (!importerReal || importerReal !== realPathOf(candidate));
  if (isOk(basePath)) return basePath;
  for (const ext of extensions) {
    if (isOk(basePath + ext)) return basePath + ext;
  }
  for (const ext of extensions) {
    const index = join6(basePath, `index${ext}`);
    if (isOk(index)) return index;
  }
  const stem = /^(.+)\.[cm]?js$/.exec(basePath)?.[1];
  return stem && [".ts", ".tsx", ".mts", ".cts", ".jsx"].map((ext) => stem + ext).find(isOk);
}

// src/core/module-interop.ts
import { isAbsolute } from "node:path";
import { transform as esbuildTransform } from "esbuild";
var DIRECTIVE_RE = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/|(["'])(?!use strict)[^\n"']*\1;?)*(["'])use strict\2/;
var FUNCTION_RE = /export\s+(?:async\s+)?function\b/y;
var NONE = /* @__PURE__ */ new Set();
function parseModule(code, id, projectRoot) {
  const oxc = loadOxc(projectRoot);
  if (!oxc) return void 0;
  const lang = /\.[cm]?ts$/.test(id) ? "ts" : "tsx";
  const result = oxc.parseSync(id, code, { lang, sourceType: "unambiguous" });
  if (result.errors.length === 0) return result.module;
  return oxc.parseSync(id, code, { lang: "jsx", sourceType: "unambiguous" }).module;
}
function readModuleSyntax(code, id, { root, babelPreset }) {
  const hasDirective = DIRECTIVE_RE.test(code);
  const module = /\b(?:import|export)\b/.test(code) ? parseModule(code, id, root) : void 0;
  if (!module) {
    return {
      isStrict: hasDirective,
      imports: NONE,
      exports: { names: [], stars: [], functions: NONE, writable: NONE }
    };
  }
  const imports = new Set(module.staticImports.map(({ moduleRequest }) => moduleRequest.value));
  for (const { moduleRequest } of module.dynamicImports) {
    imports.add(code.slice(moduleRequest.start + 1, moduleRequest.end - 1));
  }
  const found = [];
  const stars = [];
  const functions = /* @__PURE__ */ new Set();
  const local = /* @__PURE__ */ new Set();
  for (const { start, end, entries } of module.staticExports) {
    FUNCTION_RE.lastIndex = start;
    const isFunction = FUNCTION_RE.test(code);
    const isFrom = /^export\b[\s\S]*\}\s*from\b/.test(code.slice(start, end));
    for (const { exportName, importName, moduleRequest, isType } of entries) {
      if (moduleRequest) imports.add(moduleRequest.value);
      if (isType) continue;
      if (importName.kind === "AllButDefault") {
        stars.push(moduleRequest.value);
        continue;
      }
      const isDefault = exportName.kind === "Default";
      const name = isDefault ? "default" : exportName.name;
      if (isFunction) functions.add(name);
      if (!moduleRequest) local.add(name);
      found.push({ name, at: exportName.start ?? start, isFirst: isDefault || isFrom });
    }
  }
  const isExpo = babelPreset === "expo";
  const names = isExpo ? found.sort((a, b) => Number(b.isFirst) - Number(a.isFirst) || a.at - b.at).map(({ name }) => name) : found.map(({ name }) => name).sort();
  return {
    isStrict: hasDirective || isExpo && module.hasModuleSyntax,
    imports,
    exports: { names, stars, functions, writable: isExpo ? functions : local }
  };
}
var COPY_PROPS_RE = /(for\s*\(\s*let\s+([A-Za-z_$][\w$]*)\s+of\s+__getOwnPropNames\(([A-Za-z_$][\w$]*)\)\)[\s\S]{0,300}?:\s*)\(\)\s*=>\s*\3\[\2\],/g;
var UNSAFE_COPY_PROPS_RE = /for\s*\(\s*let\s+[A-Za-z_$][\w$]*\s+of\s+__getOwnPropNames\([^)]+\)\)[\s\S]{0,300}?:\s*\(\)\s*=>/;
var TO_ESM = `(mod) => { if (mod && mod.__esModule) return mod; var target = Object.create(Object(mod) === mod ? mod : Object.prototype); if (mod) Object.keys(mod).forEach((key) => key === "default" || Object.defineProperty(target, key, { get: () => mod[key], enumerable: true })); return Object.defineProperty(target, "default", { value: mod, enumerable: true }); }`;
function replaceHelpers(code, bundler, helpers) {
  let patched = code.replace(COPY_PROPS_RE, "$1((__k) => () => $3[__k])($2),");
  if (UNSAFE_COPY_PROPS_RE.test(patched)) {
    throw new Error(`vite-native: failed to patch ${bundler} __copyProps for Hermes block-scoping safety`);
  }
  for (const [name, helper] of Object.entries(helpers)) {
    const start = patched.search(new RegExp(`^\\t*var ${name} = `, "m"));
    if (start < 0) continue;
    const indent = /\t*/.exec(patched.slice(start))[0];
    const length = patched.slice(start).search(new RegExp(`\\n(?=${indent}(?:var |//|__export\\()|\\n)`));
    const lines = patched.slice(start, start + length).split("\n").length;
    const replacement = `${indent}var ${name} = ${helper};${"\n".repeat(lines - 1)}`;
    patched = patched.slice(0, start) + replacement + patched.slice(start + length);
  }
  return patched;
}
function sortExports(items, names) {
  const position = new Map(names.map((name, index) => [name, index]));
  const at = (name) => position.get(name) ?? names.length;
  return items.map((item) => {
    const [, quoted, plain, getter] = /^\s*(?:("(?:[^"\\]|\\.)*")|([^\s:]+)): (.*?),?\s*$/.exec(item);
    return { name: quoted ? JSON.parse(quoted) : plain, getter: `${quoted ?? plain}: ${getter}` };
  }).sort((a, b) => at(a.name) - at(b.name));
}
var METRO_EXPORTS_RUNTIME = `
globalThis.__vn_interop = {
  exportAll: function (target, all, writable) {
    Object.keys(all).forEach(function (name) {
      var set = writable && writable.indexOf(name) >= 0 ? function (value) {
        Object.defineProperty(target, name, { value: value, writable: true, enumerable: true, configurable: true });
      } : undefined;
      Object.defineProperty(target, name, { get: all[name], set: set, enumerable: true, configurable: Boolean(set) });
    });
  },
  toCommonJS: function (exports) {
    return Object.defineProperty(exports, "__esModule", { value: true });
  },
  toESM: ${TO_ESM},
};
`;
function applyMetroExports(code, { names, writable }) {
  const patched = replaceHelpers(code, "esbuild", {
    __export: "globalThis.__vn_interop.exportAll",
    __toCommonJS: "globalThis.__vn_interop.toCommonJS",
    __toESM: "globalThis.__vn_interop.toESM"
  });
  return patched.replace(/^(__export\([\w$]+, \{\n)([\s\S]*?)\n\}\);$/m, (_, start, items) => {
    const lines = sortExports(items.split("\n"), names).map(({ getter }) => `  ${getter}`);
    return `${start}${lines.join(",\n")}
}${writable.size > 0 ? `, ${JSON.stringify([...writable])}` : ""});`;
  });
}
async function applyMetroExportsToBundle(code, exportsOf) {
  const patched = replaceHelpers(code, "Rolldown", {
    __exportAll: `(all) => { var target = {}; Object.keys(all).forEach((name) => Object.defineProperty(target, name, { get: all[name][0] || all[name], set: all[name][1], enumerable: true })); return "__esModule" in target ? target : Object.defineProperty(target, "__esModule", { value: true }); }`,
    __toCommonJS: "(mod) => mod",
    __requireESM: "(mod) => mod",
    __toESM: TO_ESM
  });
  let result = "";
  let done = 0;
  for (const match of patched.matchAll(/__exportAll\(\{(\s)([\s\S]*?)\s+\}(?:, \d+)?\);/g)) {
    const [text, space, items] = match;
    const above = patched.lastIndexOf("\n// ", match.index);
    const list = await exportsOf(patched.slice(above + 4, patched.indexOf("\n", above + 4)));
    if (!list) continue;
    const sorted = sortExports(items.split("\n"), list.names).map(({ name, getter }) => {
      const [, before, local] = /^(.*: )\(\) => ([\w$]+)$/.exec(getter) ?? [];
      return local && list.functions.has(name) ? `${before}[() => ${local}, (_vn) => ${local} = _vn]` : getter;
    });
    const indent = /^\t*/.exec(items)[0];
    result += `${patched.slice(done, match.index)}__exportAll({${space}${indent}${sorted.join(`,
${indent}`)}${text.slice(text.lastIndexOf(items) + items.length)}`;
    done = match.index + text.length;
  }
  return result + patched.slice(done);
}
function createMixedModulesPlugin(options) {
  const runtime = METRO_EXPORTS_RUNTIME.replace("globalThis.__vn_interop", "var __vn_interop").replace(
    /\s*\n\s*/g,
    " "
  );
  return {
    name: "vite-native:mixed-modules",
    transform: {
      filter: { id: /\.[cm]?[jt]sx?$/, code: /\bmodule\.exports\b/ },
      async handler(rawCode, rawId) {
        const id = rawId.split("?")[0];
        const { exports, imports, isStrict } = readModuleSyntax(rawCode, id, options);
        if (exports.names.length + exports.stars.length === 0) return null;
        const { code, map } = await esbuildTransform(rawCode, {
          loader: /\.[cm]?ts$/.test(id) ? "ts" : "tsx",
          format: "cjs",
          target: "es2022",
          jsx: "automatic",
          sourcemap: "external",
          sourcefile: id,
          define: { this: isStrict ? "undefined" : "globalThis" }
        });
        const isOwn = /^module\.exports = __toCommonJS\(|^__reExport\(/;
        if (!code.split("\n").some((line) => line.includes("module.exports") && !isOwn.test(line))) return null;
        let result = applyMetroExports(code, exports).replaceAll("globalThis.__vn_interop", "__vn_interop");
        for (const source of imports) {
          const file = await this.resolve(source, id);
          if (file && isAbsolute(file.id)) {
            result = result.replaceAll(`require(${JSON.stringify(source)})`, `require(${JSON.stringify(file.id)})`);
          }
        }
        return { code: `${isStrict ? '"use strict"; ' : ""}${runtime}${result}`, map, moduleType: "js" };
      }
    }
  };
}

// src/core/options.ts
import { existsSync as existsSync7, readFileSync as readFileSync6 } from "node:fs";
import { createRequire as createRequire5 } from "node:module";
import { dirname as dirname8, join as join11, resolve as resolve7 } from "node:path";
import { pathToFileURL as pathToFileURL2 } from "node:url";

// src/react-native/adapter.ts
import { sep as sep3 } from "node:path";

// src/types/rolldown.ts
function toExistingRawSourceMap(map) {
  if (!map) return null;
  if (typeof map === "string") {
    try {
      return JSON.parse(map);
    } catch {
      return null;
    }
  }
  const rec = map;
  return {
    version: 3,
    sources: (rec.sources ?? []).map((s) => s ?? ""),
    names: rec.names ?? [],
    mappings: rec.mappings ?? "",
    ...rec.file ? { file: rec.file } : {},
    ...rec.sourceRoot ? { sourceRoot: rec.sourceRoot } : {},
    ...rec.sourcesContent ? { sourcesContent: rec.sourcesContent } : {}
  };
}
function toTransformResult(code, map, moduleType) {
  return {
    code,
    map: toExistingRawSourceMap(map),
    ...moduleType ? { moduleType } : {}
  };
}
function toLoadResult(code, moduleType) {
  return {
    code,
    map: null,
    ...moduleType ? { moduleType } : {}
  };
}

// src/react-native/babel-compat.ts
import { existsSync as existsSync5 } from "node:fs";
import { dirname as dirname6, join as join8 } from "node:path";

// src/core/babel-pool.ts
import { availableParallelism } from "node:os";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
var TASKS_PER_LANE = 2;
var FILES_WORTH_A_WORKER = 6;
var IDLE_MS = 2e3;
var defaultMaxWorkers = () => Math.min(4, Math.max(1, availableParallelism() - 1));
var workerUrl = () => import.meta.url.endsWith(".ts") ? new URL("./babel-worker.ts", import.meta.url) : pathToFileURL(packageFile("dist/node/babel-worker.js"));
function runHere({ request, resolve: resolve13, reject }) {
  try {
    resolve13(runBabelTransform(request.projectRoot, request.code, request.options));
  } catch (error) {
    reject(error);
  }
}
var BabelPool = class {
  queue = [];
  lanes = [];
  idleTimer;
  isScheduled = false;
  canUseWorkers = true;
  run(request, maxWorkers) {
    return new Promise((resolve13, reject) => {
      this.queue.push({ request, resolve: resolve13, reject });
      if (this.lanes.length > 0) this.assign(maxWorkers);
      else this.schedule(maxWorkers);
    });
  }
  /** Without workers, waits for the other files that are about to be queued, to see whether they are worth one. */
  schedule(maxWorkers) {
    if (this.isScheduled) return;
    this.isScheduled = true;
    setImmediate(() => {
      this.isScheduled = false;
      if (this.canUseWorkers && (this.lanes.length > 0 || this.queue.length >= FILES_WORTH_A_WORKER)) {
        this.assign(maxWorkers);
        return;
      }
      const task = this.queue.shift();
      if (task) runHere(task);
      if (this.queue.length > 0) this.schedule(maxWorkers);
    });
  }
  assign(maxWorkers) {
    clearTimeout(this.idleTimer);
    while (this.queue.length > 0) {
      let lane;
      try {
        lane = this.freeLane(maxWorkers);
      } catch {
        this.canUseWorkers = false;
        if (this.lanes.length === 0) this.schedule(maxWorkers);
        return;
      }
      if (!lane) return;
      const task = this.queue.shift();
      try {
        lane.worker.postMessage(task.request);
      } catch {
        runHere(task);
        continue;
      }
      lane.tasks.push(task);
      lane.worker.ref();
    }
    if (this.lanes.every(({ tasks }) => tasks.length === 0)) {
      this.idleTimer = setTimeout(() => this.stop(), IDLE_MS).unref();
    }
  }
  freeLane(maxWorkers) {
    const empty = this.lanes.find(({ tasks }) => tasks.length === 0);
    if (empty) return empty;
    const count = this.lanes.length;
    if (this.canUseWorkers && count < maxWorkers && (count === 0 || this.queue.length >= count * FILES_WORTH_A_WORKER)) {
      return this.startLane(maxWorkers);
    }
    return this.lanes.find(({ tasks }) => tasks.length < TASKS_PER_LANE);
  }
  startLane(maxWorkers) {
    const lane = { worker: new Worker(workerUrl()), tasks: [], hasAnswered: false };
    lane.worker.on("message", (response) => {
      lane.hasAnswered = true;
      const task = lane.tasks.shift();
      if (lane.tasks.length === 0) lane.worker.unref();
      if (!task) return;
      if ("result" in response) task.resolve(response.result);
      else task.reject(Object.assign(new Error(response.error.message), response.error));
      this.assign(maxWorkers);
    });
    const onLost = () => {
      if (!this.lanes.includes(lane)) return;
      this.lanes = this.lanes.filter((other) => other !== lane);
      if (!lane.hasAnswered) this.canUseWorkers = false;
      this.queue.unshift(...lane.tasks.splice(1));
      const [current] = lane.tasks.splice(0);
      if (current) runHere(current);
      if (this.lanes.length > 0) this.assign(maxWorkers);
      else if (this.queue.length > 0) this.schedule(maxWorkers);
    };
    lane.worker.on("error", onLost);
    lane.worker.on("exit", onLost);
    this.lanes.push(lane);
    return lane;
  }
  stop() {
    const stopped = this.lanes;
    this.lanes = [];
    for (const { worker } of stopped) void worker.terminate();
  }
};
var pool = new BabelPool();
function transformWithBabel(options, code, babelOptions) {
  const { NODE_ENV, BABEL_ENV } = process.env;
  const request = { projectRoot: options.root, code, options: babelOptions, env: { NODE_ENV, BABEL_ENV } };
  return pool.run(request, options.maxWorkers);
}

// src/core/replacements.ts
var countLines = (text) => text.split("\n").length - 1;
function applyReplacements(code, replacements) {
  const sorted = [...replacements].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = code;
  let lastStart = Number.POSITIVE_INFINITY;
  for (const { start, end, text } of sorted) {
    if (end > lastStart) continue;
    const missing = countLines(code.slice(start, end)) - countLines(text);
    out = out.slice(0, start) + text + "\n".repeat(Math.max(0, missing)) + out.slice(end);
    lastStart = start;
  }
  return out;
}

// src/react-native/expo-router.ts
import { createHash as createHash3 } from "node:crypto";
import { existsSync as existsSync4, readdirSync as readdirSync4, readFileSync as readFileSync4 } from "node:fs";
import { createRequire as createRequire2 } from "node:module";
import { dirname as dirname5, join as join7, relative as relative2, resolve as resolve4, sep as sep2 } from "node:path";
var VIRTUAL_CONTEXT_PREFIX = "\0vite-native:context:";
var VIRTUAL_CONTEXT_SPEC_PREFIX = "virtual:vite-native/context/";
function detectExpoRouterAppRoot(root, explicitRoot) {
  const absRoot = resolve4(root);
  if (explicitRoot) {
    const dir = resolve4(absRoot, explicitRoot);
    return existsSync4(dir) ? dir : void 0;
  }
  try {
    const req = createRequire2(join7(absRoot, "package.json"));
    const { getConfig } = req("expo/config");
    const plugins = getConfig(absRoot, { skipSDKVersionRequirement: true }).exp?.plugins;
    if (Array.isArray(plugins)) {
      for (const entry of plugins) {
        if (Array.isArray(entry) && entry[0] === "expo-router" && entry[1] && typeof entry[1] === "object") {
          const configured = entry[1].root;
          if (typeof configured === "string" && configured.length > 0) {
            const dir = resolve4(absRoot, configured);
            if (existsSync4(dir)) return dir;
          }
        }
      }
    }
  } catch {
  }
  for (const candidate of ["app", "src/app"]) {
    const dir = join7(absRoot, candidate);
    if (existsSync4(dir)) return dir;
  }
  return void 0;
}
function readRegexArg(node) {
  if (!node) return void 0;
  if (node.type === "RegExpLiteral" && typeof node.pattern === "string") {
    return { source: node.pattern, flags: typeof node.flags === "string" ? node.flags : "" };
  }
  if (node.type === "Literal" && node.regex && typeof node.regex === "object") {
    const r = node.regex;
    if (typeof r.pattern === "string") return { source: r.pattern, flags: typeof r.flags === "string" ? r.flags : "" };
  }
  return void 0;
}
function readBooleanArg(node) {
  if (!node) return void 0;
  if ((node.type === "BooleanLiteral" || node.type === "Literal") && typeof node.value === "boolean") {
    return node.value;
  }
  return void 0;
}
function isProcessEnvMember(node) {
  if (!node || node.type !== "MemberExpression") return null;
  const obj = node.object;
  if (!obj || obj.type !== "MemberExpression") return null;
  const rootObj = obj.object;
  const envProp = obj.property;
  if (!rootObj || rootObj.type !== "Identifier" || rootObj.name !== "process" || !envProp || envProp.type !== "Identifier" || envProp.name !== "env") {
    return null;
  }
  const prop = node.property;
  if (!prop) return null;
  if (!node.computed && prop.type === "Identifier" && typeof prop.name === "string") return prop.name;
  if (node.computed) return readStringLiteral(prop);
  return null;
}
function transformExpoRouterAndRequireContext(code, filename, options, routerAppRoot, registry) {
  const hasRouterEnv = code.includes("EXPO_ROUTER_APP_ROOT") || code.includes("EXPO_ROUTER_IMPORT_MODE");
  const hasReqContext = code.includes("require.context");
  if (!hasRouterEnv && !hasReqContext) return null;
  const parsed = parseAstSync(code, filename, {
    sourceType: "unambiguous",
    allowReturnOutsideFunction: true,
    projectRoot: options.root
  });
  if (!parsed) return null;
  const evalStringArg = (node) => {
    const lit = readStringLiteral(node);
    if (lit !== null) return lit;
    const envKey = isProcessEnvMember(node);
    if (envKey === "EXPO_ROUTER_APP_ROOT" && routerAppRoot) {
      return relative2(dirname5(filename), routerAppRoot).split(sep2).join("/") || ".";
    }
    if (envKey === "EXPO_ROUTER_IMPORT_MODE") {
      return options.routerImportMode;
    }
    return null;
  };
  const replacements = [];
  walkAst(parsed.program, (node) => {
    if (node.type === "CallExpression" && node.start != null && node.end != null) {
      const callee = node.callee;
      if (callee?.type === "MemberExpression" && !callee.computed && callee.object?.type === "Identifier" && callee.object.name === "require" && callee.property?.type === "Identifier" && callee.property.name === "context") {
        const args = Array.isArray(node.arguments) ? node.arguments : [];
        const rawDir = evalStringArg(args[0]);
        if (rawDir !== null) {
          const recursive = readBooleanArg(args[1]) ?? true;
          const regex = readRegexArg(args[2]) ?? { source: "^\\./.*$", flags: "" };
          const rawMode = evalStringArg(args[3]);
          const mode = rawMode === "lazy" ? "lazy" : "sync";
          const absDir = resolve4(dirname5(filename), rawDir);
          const hash = createHash3("sha256").update(`${absDir}\0${recursive}\0${regex.source}\0${regex.flags}\0${mode}\0${options.platform}`).digest("hex").slice(0, 16);
          const id = `${VIRTUAL_CONTEXT_PREFIX}${hash}`;
          const spec = `${VIRTUAL_CONTEXT_SPEC_PREFIX}${hash}`;
          registry.set(id, {
            id,
            dir: absDir,
            recursive,
            regExpSource: regex.source,
            regExpFlags: regex.flags,
            mode,
            platform: options.platform
          });
          replacements.push({ start: node.start, end: node.end, text: `require(${JSON.stringify(spec)})` });
          return false;
        }
      }
    }
    if (node.type === "MemberExpression" && node.start != null && node.end != null) {
      const envKey = isProcessEnvMember(node);
      if (envKey === "EXPO_ROUTER_APP_ROOT" && routerAppRoot) {
        const rel = relative2(dirname5(filename), routerAppRoot).split(sep2).join("/") || ".";
        replacements.push({ start: node.start, end: node.end, text: JSON.stringify(rel) });
        return false;
      }
      if (envKey === "EXPO_ROUTER_IMPORT_MODE") {
        replacements.push({ start: node.start, end: node.end, text: JSON.stringify(options.routerImportMode) });
        return false;
      }
    }
    return void 0;
  });
  if (replacements.length === 0) return null;
  return applyReplacements(code, replacements);
}
var OTHER_PLATFORM_RE = {
  android: /\.(?:ios|web)\.[^.]+$/i,
  ios: /\.(?:android|web)\.[^.]+$/i
};
function scanContextFiles(desc) {
  if (!existsSync4(desc.dir)) return [];
  const regex = new RegExp(desc.regExpSource, desc.regExpFlags);
  const excludePlatform = OTHER_PLATFORM_RE[desc.platform];
  const found = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync4(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const full = join7(dir, entry.name);
      if (entry.isDirectory()) {
        if (desc.recursive) walk(full);
      } else if (entry.isFile()) {
        const rel = `./${relative2(desc.dir, full).split(sep2).join("/")}`;
        if (excludePlatform.test(rel)) continue;
        if (!regex.test(rel)) continue;
        found.push({ key: rel, absPath: full });
      }
    }
  };
  walk(desc.dir);
  return found;
}
function generateContextModuleSource(desc) {
  const entries = scanContextFiles(desc);
  const mapEntries = entries.map(({ key, absPath }) => {
    const loader = desc.mode === "lazy" ? `() => Promise.resolve().then(() => require(${JSON.stringify(absPath)}))` : `() => require(${JSON.stringify(absPath)})`;
    return `  ${JSON.stringify(key)}: ${loader},`;
  }).join("\n");
  const keysList = JSON.stringify(entries.map((e) => e.key));
  const idMap = JSON.stringify(Object.fromEntries(entries.map((e) => [e.key, e.absPath])));
  return `const __ctxMap = {
${mapEntries}
};
const __ctxIds = ${idMap};
function viteNativeContext(key) {
  const loader = __ctxMap[key];
  if (!loader) throw new Error("Cannot find module '" + key + "' in context ${desc.dir.replaceAll("\\", "/")}");
  return loader();
}
viteNativeContext.keys = function keys() { return ${keysList}.slice(); };
viteNativeContext.resolve = function resolve(key) {
  if (!(key in __ctxIds)) throw new Error("Cannot resolve module '" + key + "'");
  return __ctxIds[key];
};
viteNativeContext.id = ${JSON.stringify(desc.id)};
module.exports = viteNativeContext;
`;
}
function readExpoAppConfigSafe(root) {
  try {
    const req = createRequire2(join7(resolve4(root), "package.json"));
    const { getConfig } = req("expo/config");
    return getConfig(resolve4(root), { isPublicConfig: true, skipSDKVersionRequirement: true }).exp;
  } catch {
    const appJson = join7(resolve4(root), "app.json");
    if (existsSync4(appJson)) {
      try {
        const parsed = JSON.parse(readFileSync4(appJson, "utf8"));
        return parsed.expo ?? parsed;
      } catch {
      }
    }
    return void 0;
  }
}
var SERVER_EXPORTS = /* @__PURE__ */ new Set(["loader", "generateMetadata"]);
function removeServerExports(code, id, projectRoot) {
  const parsed = parseAstSync(code, id, { sourceType: "module", projectRoot });
  if (!parsed) return null;
  const edits = parsed.program.body.flatMap((node) => {
    const declaration = node.type === "ExportNamedDeclaration" ? node.declaration : null;
    if (!declaration) return [];
    const declared = declaration.declarations ?? [declaration];
    const isServerOnly = declared.every(({ id: id2 }) => SERVER_EXPORTS.has(id2?.name ?? ""));
    return isServerOnly ? [{ start: node.start, end: node.end, text: "" }] : [];
  });
  return edits.length > 0 ? applyReplacements(code, edits) : null;
}

// src/react-native/babel-compat.ts
var WORKLET_PREFILTER_RE = /['"]worklet['"]|__workletClass|\.\s*withCallback\b|\b(?:useAnimated(?:Style|Props|Reaction|ScrollHandler|GestureHandler|Keyboard)|createAnimatedPropAdapter|useDerivedValue|useFrameCallback|useWorkletCallback|use(?:Tap|Pan|Pinch|Rotation|Fling|LongPress|Native|Manual|Hover)Gesture|runOnUI(?:Sync|Async)?|runOnJS|(?:run|schedule)OnRuntime(?:Sync|Async)?(?:WithId)?|scheduleOn(?:UI|RN)|createWorkletRuntime|executeOnUIRuntimeSync|useEvent|with(?:Timing|Spring|Decay|Sequence|Delay|Repeat|Clamp))\b|\bGesture\s*\.\s*(?:Pan|Tap|Pinch|Rotation|Fling|LongPress|ForceTouch|Hover|Manual|Native|Race|Simultaneous|Exclusive)\b/;
var INLINE_STYLE_RE = /:\s*[\w$.]+\.value\b/;
function resolveWorkletsConfig(option, tryResolve) {
  const enabled = typeof option === "object" ? option.enabled ?? "auto" : option;
  if (enabled === false) return null;
  const pluginPath = tryResolve("react-native-worklets/plugin") ?? tryResolve("react-native-reanimated/plugin");
  if (!pluginPath) {
    if (enabled === true) {
      throw new Error(
        "vite-native: `worklets: true` was set, but neither `react-native-worklets/plugin` nor `react-native-reanimated/plugin` is installed"
      );
    }
    return null;
  }
  return {
    pluginPath,
    include: typeof option === "object" ? option.include ?? [] : [],
    all: typeof option === "object" ? Boolean(option.all) : false
  };
}
function resolveReactCompilerConfig(options, tryResolve) {
  const setting = options.reactCompiler;
  if (setting === false) return null;
  let enabled = setting !== "auto";
  if (setting === "auto") {
    const exp = readExpoAppConfigSafe(options.root);
    const experiments = exp?.experiments;
    enabled = Boolean(experiments?.reactCompiler);
  }
  if (!enabled) return null;
  const pluginPath = tryResolve("babel-plugin-react-compiler");
  if (!pluginPath) {
    if (setting !== "auto") {
      throw new Error("vite-native: `reactCompiler` is enabled, but `babel-plugin-react-compiler` is not installed");
    }
    return null;
  }
  const userOpts = typeof setting === "object" && setting !== null ? setting : {};
  const optOut = userOpts.customOptOutDirectives ?? [];
  return {
    pluginPath,
    pluginOptions: {
      target: "19",
      panicThreshold: options.dev ? void 0 : "NONE",
      ...userOpts,
      ...options.babelPreset === "expo" ? {
        environment: { enableResetCacheOnSourceFileChanges: options.dev, ...userOpts.environment },
        customOptOutDirectives: [.../* @__PURE__ */ new Set(["widget", "use no memo", "use no forget", ...optOut])]
      } : {}
    }
  };
}
function collectPatternNames2(pattern, out) {
  if (!pattern) return;
  if (pattern.type === "Identifier" && typeof pattern.name === "string") {
    out.add(pattern.name);
    return;
  }
  if (pattern.type === "AssignmentPattern") {
    collectPatternNames2(pattern.left, out);
  } else if (pattern.type === "RestElement") {
    collectPatternNames2(pattern.argument, out);
  } else if (pattern.type === "ArrayPattern" && Array.isArray(pattern.elements)) {
    for (const el of pattern.elements) {
      if (el) collectPatternNames2(el, out);
    }
  } else if (pattern.type === "ObjectPattern" && Array.isArray(pattern.properties)) {
    for (const prop of pattern.properties) {
      if (prop.type === "RestElement") collectPatternNames2(prop.argument, out);
      else collectPatternNames2(prop.value, out);
    }
  }
}
function collectBlockDeclarations(statements, out) {
  for (const statement of statements) {
    if (statement?.type === "VariableDeclaration") {
      for (const { id } of statement.declarations) collectPatternNames2(id, out);
    } else if (statement?.type === "FunctionDeclaration" || statement?.type === "ClassDeclaration") {
      collectPatternNames2(statement.id, out);
    }
  }
}
function isPlatformMember(value, property) {
  const node = value;
  if (node.type !== "MemberExpression" || node.optional) return false;
  const object = node.object;
  const key = node.property;
  const name = node.computed ? readStringLiteral(key) : readKeyName(key);
  return object.type === "Identifier" && object.name === "Platform" && name === property;
}
function findImportSource(program, name) {
  for (const statement of program.body) {
    if (statement.type !== "ImportDeclaration") continue;
    const locals = statement.specifiers.map(({ local }) => local.name);
    if (locals.includes(name)) return readStringLiteral(statement.source);
  }
  return null;
}
function pickArm(arms, platform) {
  const byName = /* @__PURE__ */ new Map();
  for (const arm of arms.properties) {
    if (!isObjectPropertyNode(arm) || arm.computed) return null;
    byName.set(readKeyName(arm.key), arm);
  }
  return byName.has(null) ? null : byName.get(platform) ?? byName.get("native") ?? byName.get("default");
}
var PLATFORM_RE = /\bPlatform\s*(?:\.\s*(?:select|OS)\b|\[)/;
var INDIRECT_PLATFORM_RE = /\.\s*Platform\b|\bPlatform\s*:|\bPlatform\s+as\b|require\(\s*['"]react-native['"/]|['"]react-native\/Libraries\/Utilities\/Platform['"]/;
function findPlatformConstants(code, id, platform, projectRoot, inline) {
  if (!PLATFORM_RE.test(code)) return [];
  const parsed = parseAstSync(code, id, { sourceType: "unambiguous", allowReturnOutsideFunction: true, projectRoot });
  if (!parsed) return [];
  if (inline !== "all") {
    const source = findImportSource(parsed.program, "Platform");
    const isOwn = /[\\/]node_modules[\\/]react-native[\\/]/.test(id) && /^\.{1,2}\/(.*\/)?Platform$/.test(source ?? "");
    const isReactNative = isOwn || /^react-native(\/|$)/.test(source ?? "");
    if (source !== null && !(inline === "react-native" && isReactNative)) return [];
  }
  const replacements = [];
  const visit = (node, isShadowed, parent, parentKey) => {
    if (node.type === "CallExpression" && !node.optional && !isShadowed && isPlatformMember(node.callee, "select")) {
      const [arms] = node.arguments;
      const picked = arms?.type === "ObjectExpression" ? pickArm(arms, platform) : null;
      if (picked === void 0) {
        replacements.push({ start: node.start, end: node.end, text: "undefined" });
        return;
      }
      if (picked) {
        const value = picked.method ? picked : picked.value;
        const key = JSON.stringify(readKeyName(picked.key));
        replacements.push(
          { start: node.start, end: value.start, text: picked.method ? "({" : "(" },
          { start: value.end, end: node.end, text: picked.method ? `})[${key}]` : ")" }
        );
        visit(value, isShadowed, picked, "value");
        return;
      }
    }
    const isWritten = parent?.type === "AssignmentExpression" && parentKey === "left" || parent?.type === "UpdateExpression";
    if (!isShadowed && !isWritten && isPlatformMember(node, "OS") && (inline === "all" || !node.computed)) {
      replacements.push({ start: node.start, end: node.end, text: JSON.stringify(platform) });
      return;
    }
    const declared = /* @__PURE__ */ new Set();
    if (/Function/.test(node.type)) {
      collectPatternNames2(node.id, declared);
      for (const param of node.params ?? []) collectPatternNames2(param, declared);
    } else if (node.type === "CatchClause") {
      collectPatternNames2(node.param, declared);
    } else if (node.type === "BlockStatement") {
      collectBlockDeclarations(node.body, declared);
    } else if (/^For/.test(node.type)) {
      collectBlockDeclarations([node.init ?? node.left], declared);
    }
    const isInnerShadowed = isShadowed || declared.has("Platform");
    for (const [key, val] of Object.entries(node)) {
      if (key === "start" || key === "end" || key === "loc" || key === "range") continue;
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === "object" && typeof item.type === "string") {
            visit(item, isInnerShadowed, node, key);
          }
        }
      } else if (val && typeof val === "object" && typeof val.type === "string") {
        visit(val, isInnerShadowed, node, key);
      }
    }
  };
  visit(parsed.program, false);
  return replacements;
}
function createReactBabelCompatPlugins(options) {
  const tryResolve = createBabelPluginResolver(options.root);
  const plugins = [];
  const envName = babelEnvName(options.dev);
  const babelCacheDir = join8(options.cacheDir, "babel-compat");
  const reactCompiler = resolveReactCompilerConfig(options, tryResolve);
  const worklets = resolveWorkletsConfig(options.worklets, tryResolve);
  const userBabel = options.babel?.plugins && options.babel.plugins.length > 0 ? options.babel : void 0;
  if (reactCompiler || worklets || userBabel) {
    const handler = async (rawCode, rawId) => {
      const id2 = rawId.split("?")[0] ?? rawId;
      const norm = id2.replaceAll("\\", "/");
      const isNodeMod = norm.includes("/node_modules/");
      const compilerPlugins = [];
      const activePlugins = [];
      if (reactCompiler && !isNodeMod) {
        const { pluginPath, pluginOptions } = reactCompiler;
        const { sources } = pluginOptions;
        if (typeof sources !== "function") compilerPlugins.push([pluginPath, pluginOptions]);
        else if (sources(id2)) compilerPlugins.push([pluginPath, { ...pluginOptions, sources: [""] }]);
      }
      if (userBabel) {
        const excluded = userBabel.exclude?.some((re) => re.test(norm)) ?? false;
        const included = !excluded && (userBabel.include && userBabel.include.length > 0 ? userBabel.include.some((re) => re.test(norm) || re.test(rawCode)) : !isNodeMod);
        if (included && userBabel.plugins) {
          for (const spec of userBabel.plugins) {
            if (typeof spec === "string") {
              activePlugins.push(tryResolve(spec) ?? spec);
            } else {
              activePlugins.push([tryResolve(spec[0]) ?? spec[0], spec[1]]);
            }
          }
        }
      }
      if (worklets) {
        const matchWorklet = worklets.all && !isNodeMod || WORKLET_PREFILTER_RE.test(rawCode) || options.dev && rawCode.includes("style=") && INLINE_STYLE_RE.test(rawCode) || worklets.include.some((re) => re.test(norm) || re.test(rawCode));
        if (matchWorklet) {
          activePlugins.push(worklets.pluginPath);
        }
      }
      if (compilerPlugins.length + activePlugins.length === 0) return null;
      const key = sha256Short(
        "babel-compat-v5",
        options.dev ? "dev" : "prod",
        envName,
        process.env.NODE_ENV ?? "",
        options.platform,
        // Options may hold functions, such as React Compiler's `sources`.
        JSON.stringify(
          [compilerPlugins, activePlugins],
          (_, v) => typeof v === "function" || v instanceof RegExp ? String(v) : v
        ),
        id2,
        rawCode
      );
      const isTs = /\.m?ts$/.test(id2) || /\.cts$/.test(id2);
      const isTsx = id2.endsWith(".tsx");
      const outModuleType = isTsx ? "jsx" : isTs ? "js" : void 0;
      const cached = readDiskCache(babelCacheDir, key, options.resetCache);
      if (cached) return toTransformResult(cached.code, cached.map, outModuleType);
      const maps = [];
      const runBabel = async (code2, parserPlugins, plugins3) => {
        const res = await transformWithBabel(options, code2, {
          filename: id2,
          envName,
          babelrc: false,
          configFile: false,
          // Release builds edit the result without a source map, which needs statements on their own lines.
          compact: options.dev,
          sourceMaps: true,
          parserOpts: { plugins: parserPlugins },
          plugins: plugins3
        });
        if (res?.code == null) return null;
        if (res.map) maps.push(res.map);
        return res.code;
      };
      const decorators = userBabel ? [] : ["decorators-legacy"];
      let code = rawCode;
      let plugins2 = [...compilerPlugins, ...activePlugins];
      if (isTs || isTsx) {
        if (compilerPlugins.length > 0) {
          code = await runBabel(code, ["typescript", "decorators-legacy", ...isTs ? [] : ["jsx"]], compilerPlugins);
          if (code === null) return null;
        }
        const stripped = stripTypeScriptFast(id2, code, options.root);
        code = stripped.code;
        if (stripped.map) maps.push(stripped.map);
        plugins2 = activePlugins;
      }
      if (plugins2.length > 0) code = await runBabel(code, [...decorators, ...isTs ? [] : ["jsx"]], plugins2);
      if (code === null) return null;
      const composed = composeMaps(maps);
      const entry = { code, map: composed };
      writeDiskCache(babelCacheDir, key, entry);
      return toTransformResult(entry.code, entry.map, outModuleType);
    };
    const id = { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/] };
    const inPackage = /[\\/]node_modules[\\/]/;
    const selectsFiles = Boolean(userBabel?.include?.length || worklets?.include.length);
    plugins.push(
      {
        name: "vite-native:react-babel-compat",
        transform: { filter: { id: selectsFiles ? id : { ...id, exclude: [...id.exclude, inPackage] } }, handler }
      },
      ...worklets && !selectsFiles ? [
        {
          name: "vite-native:react-babel-compat-packages",
          transform: {
            filter: {
              id: { include: /[\\/]node_modules[\\/].*\.[cm]?[jt]sx?$/, exclude: id.exclude },
              code: { include: options.dev ? [WORKLET_PREFILTER_RE, INLINE_STYLE_RE] : WORKLET_PREFILTER_RE }
            },
            handler
          }
        }
      ] : []
    );
  }
  if (options.inlinePlatform) {
    const preset = options.babelPreset === "react-native" ? tryResolve("@react-native/babel-preset") : void 0;
    const inlinePlugin = preset ? join8(dirname6(preset), "inline-platform-plugin.js") : "";
    const hasInlinePlugin = existsSync5(inlinePlugin);
    plugins.push({
      name: "vite-native:platform-select-fold",
      transform: {
        filter: {
          id: { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/] },
          code: { include: hasInlinePlugin ? /\bPlatform\b/ : PLATFORM_RE }
        },
        async handler(rawCode, rawId) {
          const id = rawId.split("?")[0] ?? rawId;
          let code = rawCode;
          let map = null;
          if (hasInlinePlugin && INDIRECT_PLATFORM_RE.test(code) && /\b(?:select|OS)\b/.test(code)) {
            const key = sha256Short("inline-platform-v1", inlinePlugin, options.platform, id, code);
            let entry = readDiskCache(babelCacheDir, key, options.resetCache);
            if (!entry) {
              const result = await transformWithBabel(options, code, {
                filename: id,
                babelrc: false,
                configFile: false,
                sourceMaps: true,
                parserOpts: {
                  plugins: [
                    .../\.[cm]?tsx?$/.test(id) ? ["typescript"] : [],
                    .../\.[cm]?ts$/.test(id) ? [] : ["jsx"]
                  ]
                },
                plugins: [[inlinePlugin, { platform: options.platform }]]
              });
              if (result?.code == null) throw new Error(`vite-native: replacing Platform in ${id} returned nothing`);
              entry = { code: result.code, map: result.map ?? null };
              writeDiskCache(babelCacheDir, key, entry);
            }
            code = entry.code;
            map = entry.map ?? null;
          }
          const edits = cachedAnalysis(
            options,
            `platform-${options.inlinePlatform}-${options.platform}`,
            code,
            id,
            () => findPlatformConstants(code, id, options.platform, options.root, options.inlinePlatform)
          );
          if (edits.length === 0 && code === rawCode) return null;
          return toTransformResult(applyReplacements(code, edits), map);
        }
      }
    });
  }
  return plugins;
}

// src/react-native/entry.ts
import { existsSync as existsSync6, readFileSync as readFileSync5, statSync as statSync4 } from "node:fs";
import { createRequire as createRequire3 } from "node:module";
import { dirname as dirname7, isAbsolute as isAbsolute2, join as join9, relative as relative3, resolve as resolve5 } from "node:path";
var VIRTUAL_METRO_ENTRY_RE = /(?:\.expo[\\/]\.virtual-metro-entry|index\.bundle$)/;
function isFile2(p) {
  try {
    return statSync4(p).isFile();
  } catch {
    return false;
  }
}
function probeEntryBase(base, platform) {
  if (isFile2(base)) return base;
  const exts = [
    `.${platform}.tsx`,
    `.${platform}.ts`,
    `.${platform}.jsx`,
    `.${platform}.js`,
    ".native.tsx",
    ".native.ts",
    ".native.jsx",
    ".native.js",
    ".tsx",
    ".ts",
    ".jsx",
    ".js",
    ".mjs",
    ".cjs"
  ];
  for (const ext of exts) {
    if (isFile2(base + ext)) return base + ext;
  }
  for (const ext of exts) {
    const idx = join9(base, `index${ext}`);
    if (isFile2(idx)) return idx;
  }
  return void 0;
}
function readPackageMain(root) {
  const pkgPath = join9(root, "package.json");
  if (!existsSync6(pkgPath)) return void 0;
  try {
    const pkg = JSON.parse(readFileSync5(pkgPath, "utf8"));
    return typeof pkg.main === "string" && pkg.main.trim().length > 0 ? pkg.main.trim() : void 0;
  } catch {
    return void 0;
  }
}
function resolveAppEntry(root, platform, explicitEntry) {
  const absRoot = resolve5(root);
  const req = createRequire3(join9(absRoot, "package.json"));
  const trySpecifier = (spec) => {
    const normalized = spec.replaceAll("\\", "/");
    if (normalized === "expo/AppEntry" || normalized === "expo/AppEntry.js" || normalized === "node_modules/expo/AppEntry.js" || normalized.endsWith("/expo/AppEntry.js")) {
      const appFile = probeEntryBase(join9(absRoot, "App"), platform);
      if (appFile) return { kind: "expo-app-entry", appComponentPath: appFile, mainModuleName: "index" };
    }
    if (spec.startsWith(".") || isAbsolute2(spec) || spec.startsWith("src/") || spec.startsWith("app/")) {
      const hit = probeEntryBase(resolve5(absRoot, spec), platform);
      if (hit) {
        const rel = relative3(absRoot, hit).replaceAll("\\", "/").replace(/\.[^.]+$/, "");
        return { kind: "file", path: hit, mainModuleName: rel || "index" };
      }
    }
    try {
      const resolved = req.resolve(spec);
      if (resolved.replaceAll("\\", "/").endsWith("/expo/AppEntry.js")) {
        const appFile = probeEntryBase(join9(absRoot, "App"), platform);
        if (appFile) return { kind: "expo-app-entry", appComponentPath: appFile, mainModuleName: "index" };
      }
      const rel = relative3(absRoot, resolved).replaceAll("\\", "/");
      return {
        kind: "file",
        path: resolved,
        mainModuleName: rel.startsWith("..") ? spec.replace(/\.[^.]+$/, "") : rel.replace(/\.[^.]+$/, "")
      };
    } catch {
    }
    const direct = probeEntryBase(resolve5(absRoot, spec), platform);
    if (direct) {
      return {
        kind: "file",
        path: direct,
        mainModuleName: relative3(absRoot, direct).replaceAll("\\", "/").replace(/\.[^.]+$/, "")
      };
    }
    return void 0;
  };
  if (explicitEntry && !VIRTUAL_METRO_ENTRY_RE.test(explicitEntry)) {
    const hit = trySpecifier(explicitEntry);
    if (hit) return hit;
    throw new Error(`vite-native: could not resolve entry file ${JSON.stringify(explicitEntry)} from ${absRoot}`);
  }
  const pkgMain = readPackageMain(absRoot);
  if (pkgMain) {
    const hit = trySpecifier(pkgMain);
    if (hit) return hit;
  }
  for (const candidate of ["index", "src/index", "App"]) {
    const hit = probeEntryBase(join9(absRoot, candidate), platform);
    if (hit) {
      if (candidate === "App") {
        try {
          req.resolve("expo/package.json");
          return { kind: "expo-app-entry", appComponentPath: hit, mainModuleName: "index" };
        } catch {
        }
      }
      return { kind: "file", path: hit, mainModuleName: candidate };
    }
  }
  throw new Error(
    `vite-native: could not locate an entry file in ${absRoot}. Set "main" in package.json, pass entryFile, or create index.js / index.ts.`
  );
}
function tryResolveOptional(root, specifier) {
  try {
    return createRequire3(join9(resolve5(root), "package.json")).resolve(specifier);
  } catch {
    return void 0;
  }
}
function generateReactNativeVirtualEntry(options) {
  const entry = resolveAppEntry(options.root, options.platform, options.entryFile);
  const lines = [
    `require("@react-native/js-polyfills/console.js");`,
    `require("@react-native/js-polyfills/error-guard.js");`,
    `require("react-native/Libraries/Core/InitializeCore.js");`
  ];
  if (tryResolveOptional(options.root, "expo/virtual/streams.js")) {
    lines.push(`require("expo/virtual/streams.js");`);
  }
  if (entry.kind === "expo-app-entry") {
    lines.push(
      `const registerRootComponent = require("expo/src/launch/registerRootComponent").default || require("expo/src/launch/registerRootComponent");`,
      `const AppMod = require(${JSON.stringify(entry.appComponentPath)});`,
      `registerRootComponent(AppMod.default || AppMod);`
    );
  } else {
    lines.push(`require(${JSON.stringify(entry.path)});`);
  }
  return `${lines.join("\n")}
`;
}
function resolveMainModuleName(root, platform, explicitEntry) {
  try {
    return resolveAppEntry(root, platform, explicitEntry).mainModuleName;
  } catch {
    return "index";
  }
}

// src/react-native/expo-manifest.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import { createRequire as createRequire4 } from "node:module";
import { join as join10, resolve as resolve6 } from "node:path";
function isExpoManifestRequest(req, pathname) {
  if (pathname === "/manifest" || pathname === "/index.exp") return true;
  if (pathname !== "/") return false;
  if (req.headers["expo-platform"]) return true;
  const accept = String(req.headers.accept ?? "").toLowerCase();
  return accept.includes("application/expo+json") || accept.includes("multipart/mixed");
}
function parsePlatform(req, url) {
  const header = String(req.headers["expo-platform"] ?? "").toLowerCase();
  if (header === "ios" || header === "android") return header;
  const query = (url.searchParams.get("platform") ?? "").toLowerCase();
  if (query === "ios" || query === "android") return query;
  return "ios";
}
function resolveRuntimeVersion(root, exp, platform) {
  const app = exp;
  const native = exp[platform] ?? {};
  const configured = native.runtimeVersion ?? app.runtimeVersion;
  if (typeof configured === "string" && configured.length > 0) return configured;
  const policy = typeof configured === "object" ? configured.policy : void 0;
  if (policy === "appVersion" || policy === "nativeVersion") {
    const version = native.version ?? app.version ?? "1.0.0";
    if (policy === "appVersion") return version;
    return `${version}(${platform === "ios" ? native.buildNumber ?? "1" : native.versionCode ?? 1})`;
  }
  if (typeof exp.sdkVersion === "string" && exp.sdkVersion.length > 0) return `exposdk:${exp.sdkVersion}`;
  try {
    const req = createRequire4(join10(resolve6(root), "package.json"));
    const expoPkg = req("expo/package.json");
    if (expoPkg.version) {
      const major = expoPkg.version.split(".")[0];
      return `exposdk:${major}.0.0`;
    }
  } catch {
  }
  return "1.0.0";
}
function encodeMultipartManifest(manifestJson) {
  const boundary = `vite-native-${randomUUID2().replaceAll("-", "")}`;
  const body = `--${boundary}\r
Content-Disposition: form-data; name="manifest"\r
Content-Type: application/json; charset=utf-8\r
\r
${manifestJson}\r
--${boundary}--\r
`;
  return { contentType: `multipart/mixed; boundary=${boundary}`, body };
}
function createExpoManifestMiddleware(ctx) {
  return (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    const parsed = new URL(req.url ?? "/", `http://localhost:${ctx.port}`);
    if (!isExpoManifestRequest(req, parsed.pathname)) {
      next();
      return;
    }
    const platform = parsePlatform(req, parsed);
    const exp = readExpoAppConfigSafe(ctx.root) ?? { name: "app", slug: "app" };
    const slug = typeof exp.slug === "string" && exp.slug ? exp.slug : "app";
    const hostHeader = String(req.headers.host ?? `localhost:${ctx.port}`);
    const proto = (String(req.headers["x-forwarded-proto"] ?? "http").split(",")[0] ?? "http").trim();
    const mainModuleName = resolveMainModuleName(ctx.root, platform);
    const cleanEntry = mainModuleName.replace(/^\/+/, "");
    const bundleUrl = `${proto}://${hostHeader}/${cleanEntry}.bundle?platform=${platform}&dev=true&minify=false`;
    const runtimeVersion = resolveRuntimeVersion(ctx.root, exp, platform);
    const easProjectId = exp.extra?.eas?.projectId;
    const manifest = {
      id: randomUUID2(),
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      runtimeVersion,
      launchAsset: {
        key: "bundle",
        contentType: "application/javascript",
        url: bundleUrl
      },
      assets: [],
      metadata: {},
      extra: {
        ...easProjectId ? { eas: { projectId: easProjectId } } : {},
        expoClient: {
          ...exp,
          hostUri: hostHeader
        },
        expoGo: {
          debuggerHost: hostHeader,
          developer: {
            tool: "expo-cli",
            projectRoot: ctx.root
          },
          packagerOpts: {
            dev: true
          },
          mainModuleName: cleanEntry
        },
        scopeKey: `@anonymous/${slug}-vite-native`
      }
    };
    const json = JSON.stringify(manifest);
    const accept = String(req.headers.accept ?? "").toLowerCase();
    res.statusCode = 200;
    res.setHeader("expo-protocol-version", "0");
    res.setHeader("expo-sfv-version", "0");
    res.setHeader("cache-control", "private, max-age=0");
    if (accept.includes("multipart/mixed")) {
      const { contentType: contentType2, body } = encodeMultipartManifest(json);
      res.setHeader("content-type", contentType2);
      res.end(req.method === "HEAD" ? void 0 : body);
      return;
    }
    const contentType = accept.includes("application/expo+json") ? "application/expo+json; charset=utf-8" : "application/json; charset=utf-8";
    res.setHeader("content-type", contentType);
    res.end(req.method === "HEAD" ? void 0 : json);
  };
}

// src/react-native/fast-refresh.ts
function createReactFastRefreshPlugin(options) {
  if (!options.dev || !options.fastRefresh) return null;
  const tryResolve = createBabelPluginResolver(options.root);
  const babelRefresh = tryResolve("react-refresh/babel");
  return {
    name: "vite-native:react-fast-refresh",
    transform: {
      filter: {
        id: { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/, /[\\/]node_modules[\\/]/] }
      },
      handler(rawCode, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        const oxc = transformReactFastRefreshOxc(id, rawCode, {
          refresh: true,
          projectRoot: options.root
        });
        if (oxc) {
          return toTransformResult(oxc.code, oxc.map, "js");
        }
        if (!babelRefresh) return null;
        const isTs = /\.tsx?$/.test(id);
        const res = runBabelTransform(options.root, rawCode, {
          filename: id,
          envName: "development",
          babelrc: false,
          configFile: false,
          sourceMaps: true,
          parserOpts: { plugins: isTs ? ["typescript", "jsx"] : ["jsx"] },
          plugins: [[babelRefresh, { skipEnvCheck: true }]]
        });
        if (res?.code == null) return null;
        return toTransformResult(res.code, res.map ?? null);
      }
    }
  };
}

// src/react-native/adapter.ts
function reactNativeAdapter() {
  const contexts = /* @__PURE__ */ new Map();
  const routerRootsByProject = /* @__PURE__ */ new Map();
  const getRouterRoot = (options) => {
    const key = `${options.root}\0${options.routerRoot ?? ""}`;
    if (!routerRootsByProject.has(key)) {
      routerRootsByProject.set(key, detectExpoRouterAppRoot(options.root, options.routerRoot));
    }
    return routerRootsByProject.get(key);
  };
  return {
    name: "react-native",
    virtualEntry(options) {
      return generateReactNativeVirtualEntry(options);
    },
    hmrClientPath(options) {
      return options.dev ? packageFile("src/react-native/hmr-client.ts") : void 0;
    },
    useReactFastRefresh(options) {
      return options.dev && options.fastRefresh;
    },
    resolveId(source) {
      if (source.startsWith(VIRTUAL_CONTEXT_PREFIX)) return source;
      if (source.startsWith(VIRTUAL_CONTEXT_SPEC_PREFIX)) {
        return `${VIRTUAL_CONTEXT_PREFIX}${source.slice(VIRTUAL_CONTEXT_SPEC_PREFIX.length)}`;
      }
      return null;
    },
    load(id) {
      if (id.startsWith(VIRTUAL_CONTEXT_PREFIX)) {
        const desc = contexts.get(id);
        if (!desc) throw new Error(`vite-native: missing require.context descriptor for ${id}`);
        return toLoadResult(generateContextModuleSource(desc), "js");
      }
      return null;
    },
    transformPlugins(options) {
      const routerPlugin = {
        name: "vite-native:expo-router-context",
        enforce: "pre",
        transform: {
          filter: {
            id: { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/] },
            code: { include: /EXPO_ROUTER_APP_ROOT|EXPO_ROUTER_IMPORT_MODE|require\.context/ }
          },
          handler(rawCode, rawId) {
            const id = rawId.split("?")[0] ?? rawId;
            const rewritten = transformExpoRouterAndRequireContext(
              rawCode,
              id,
              options,
              getRouterRoot(options),
              contexts
            );
            return rewritten === null ? null : { code: rewritten, map: null };
          }
        }
      };
      const routesPlugin = {
        name: "vite-native:expo-routes",
        enforce: "pre",
        transform: {
          filter: {
            id: { include: /\.[jt]sx?$/, exclude: [/^\0/, /[\\/]node_modules[\\/]/] },
            code: { include: /\bexport\b[^;=(]*\b(?:loader|generateMetadata)\b|^\s*['"]use dom['"]/m }
          },
          handler(rawCode, rawId) {
            const id = rawId.split("?")[0] ?? rawId;
            if (/^(?:\s|\/\/.*\n|\/\*[\s\S]*?\*\/)*['"]use dom['"]/.test(rawCode)) {
              throw new Error(`vite-native: DOM components ("use dom") are not supported yet: ${id}`);
            }
            const routes = getRouterRoot(options);
            if (!routes || !id.startsWith(`${routes.replaceAll("\\", "/")}/`)) return null;
            const code = removeServerExports(rawCode, id, options.root);
            return code === null ? null : { code, map: null };
          }
        }
      };
      const compatPlugins = createReactBabelCompatPlugins(options);
      const refreshPlugin = createReactFastRefreshPlugin(options);
      return [
        routerPlugin,
        ...options.babelPreset === "expo" ? [routesPlugin] : [],
        ...compatPlugins,
        ...refreshPlugin ? [refreshPlugin] : []
      ];
    },
    configureDevMiddleware(ctx) {
      return createExpoManifestMiddleware(ctx);
    },
    onFileEvent(event, absFilePath, _options, ctx) {
      if (event !== "add" && event !== "unlink") return;
      for (const [id, desc] of contexts) {
        const prefix = desc.dir.endsWith(sep3) ? desc.dir : `${desc.dir}${sep3}`;
        if (absFilePath.startsWith(prefix) && ctx.hasModule(id)) {
          ctx.invalidate(id);
        }
      }
    },
    invalidateCaches() {
      routerRootsByProject.clear();
    }
  };
}

// src/types/config.ts
function validateViteNativeOptions(options) {
  assertNativePlatform(options.platform, "vite-native");
  if (options.dev !== void 0 && typeof options.dev !== "boolean") {
    throw new Error(`vite-native: \`dev\` must be a boolean, got ${typeof options.dev}`);
  }
  if (options.routerImportMode !== void 0 && options.routerImportMode !== "sync" && options.routerImportMode !== "lazy") {
    throw new Error(
      `vite-native: \`routerImportMode\` must be "sync" or "lazy", got ${JSON.stringify(options.routerImportMode)}`
    );
  }
  if (options.css !== void 0 && options.css !== "ignore" && options.css !== "error") {
    throw new Error(`vite-native: \`css\` must be "ignore" or "error", got ${JSON.stringify(options.css)}`);
  }
  if (options.assetExtensions !== void 0 && !Array.isArray(options.assetExtensions)) {
    throw new Error("vite-native: `assetExtensions` must be an array of strings");
  }
  if (options.singletons !== void 0 && !Array.isArray(options.singletons)) {
    throw new Error("vite-native: `singletons` must be an array of package names");
  }
  for (const key of ["conditions", "mainFields"]) {
    if (options.resolve?.[key] !== void 0 && !Array.isArray(options.resolve[key])) {
      throw new Error(`vite-native: \`resolve.${key}\` must be an array of strings`);
    }
  }
}
function validatePort(port, label = "port") {
  if (typeof port !== "number" || !Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`vite-native: ${label} must be an integer between 0 and 65535, got ${JSON.stringify(port)}`);
  }
  return port;
}

// src/core/user-plugins.ts
import { transform as esbuildTransform2 } from "esbuild";
var WEB_ONLY_PLUGIN_RE = /^(?:vite:|builtin:|@vitejs\/plugin-react|vite-plugin-react|react-refresh|@tailwindcss\/vite)/;
var isWebOnlyPlugin = (name) => WEB_ONLY_PLUGIN_RE.test(name);
var isUserNativePlugin = (plugin) => !isWebOnlyPlugin(plugin.name) && !/^vite-native(?::|$)/.test(plugin.name);
var expectsJavaScript = (plugin) => Boolean(plugin.transform) && plugin.enforce !== "pre" && isUserNativePlugin(plugin);
async function toJavaScript(code, id) {
  const ext = /\.([cm]?ts|tsx|jsx)$/.exec(id)?.[1];
  if (!ext) return null;
  const out = await esbuildTransform2(code, {
    loader: ext === "tsx" || ext === "jsx" ? ext : "ts",
    target: "es2022",
    jsx: "automatic",
    sourcemap: "external",
    sourcefile: id
  });
  return { code: out.code, map: out.map };
}
var BUILD_HOOKS = ["buildStart", "resolveId", "load", "transform"];
async function resolveUserPlugins(root, plugins, dev) {
  const { resolveConfig } = await loadVite(root);
  const inlineConfig = { root, configFile: false, plugins, mode: dev ? "development" : "production" };
  return withViteSafeErrorCapture(() => resolveConfig(inlineConfig, "build", inlineConfig.mode));
}
async function createUserBuildPlugins(config, platform) {
  const environment = {
    name: platform,
    mode: "build",
    config: { ...config, consumer: "server" },
    getTopLevelConfig: () => config
  };
  const active = [];
  const add = async (candidate, enforce) => {
    const plugin = await candidate;
    if (!plugin) return;
    if (Array.isArray(plugin)) {
      for (const item of plugin) await add(item, enforce);
      return;
    }
    const applied = await plugin.applyToEnvironment?.(environment);
    if (applied === false) return;
    if (applied && typeof applied === "object") return add(applied, plugin.enforce);
    active.push({ ...plugin, enforce: plugin.enforce ?? enforce });
  };
  const viteAlias = config.plugins.find((plugin) => plugin.name === "alias");
  const hasAlias = config.resolve.alias.some(({ find }) => !String(find).includes("@vite"));
  for (const plugin of config.plugins) {
    if ((plugin !== viteAlias || hasAlias) && isUserNativePlugin(plugin)) await add(plugin);
  }
  const bound = active.map((plugin) => {
    const out = { name: plugin.name, enforce: plugin.enforce };
    for (const name of BUILD_HOOKS) {
      const hook = plugin[name];
      if (!hook) continue;
      const run = typeof hook === "function" ? hook : hook.handler;
      const handler = function(...args) {
        this.environment ??= environment;
        return run.apply(this, args);
      };
      out[name] = typeof hook === "function" ? handler : { ...hook, handler };
    }
    return out;
  });
  const normal = bound.filter((p) => p.enforce !== "pre");
  if (normal.some(expectsJavaScript)) {
    normal.unshift({ name: "vite-native:to-javascript", transform: (code, id) => toJavaScript(code, id) });
  }
  return { pre: bound.filter((p) => p.enforce === "pre"), normal };
}

// src/core/options.ts
var USER_VITE_CONFIG_FILES = [
  "vite.config.ts",
  "vite.config.mts",
  "vite.config.js",
  "vite.config.mjs",
  "vite.config.cjs"
];
var SHARED_OPTION_KEYS = [
  "entryFile",
  "assetExtensions",
  "treeShakeReactNativeImports",
  "maxWorkers",
  "fastRefresh",
  "worklets",
  "reactCompiler",
  "babel",
  "routerRoot",
  "routerImportMode",
  "css",
  "stubbedPackages",
  "stubbedFiles",
  "stubbedDirectories",
  "singletons",
  "resolve",
  "adapter"
];
var DEFAULT_SINGLETONS = [
  "react",
  "react-native",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "expo",
  "expo-router",
  "expo-modules-core"
];
async function flattenPlugins(input, depth = 0) {
  if (depth > 4 || input == null) return [];
  const awaited = await input;
  if (Array.isArray(awaited)) {
    const out = [];
    for (const item of awaited) out.push(...await flattenPlugins(item, depth + 1));
    return out;
  }
  if (typeof awaited === "object") return [awaited];
  return [];
}
async function withViteSafeErrorCapture(fn) {
  const errCtor = Error;
  const prevPrepare = errCtor.prepareStackTrace;
  const origCapture = errCtor.captureStackTrace;
  if (prevPrepare !== void 0) Reflect.deleteProperty(errCtor, "prepareStackTrace");
  if (typeof origCapture === "function") {
    errCtor.captureStackTrace = function safeCaptureStackTrace(targetObject, constructorOpt) {
      try {
        origCapture.call(this, targetObject, constructorOpt);
      } catch {
        if (targetObject && typeof targetObject === "object") {
          targetObject.stack = new Error().stack;
        }
      }
    };
  }
  try {
    return await fn();
  } finally {
    if (typeof origCapture === "function") errCtor.captureStackTrace = origCapture;
    if (prevPrepare !== void 0) errCtor.prepareStackTrace = prevPrepare;
  }
}
async function loadVite(root) {
  try {
    const viteEntry = createRequire5(join11(resolve7(root), "package.json")).resolve("vite");
    return await import(pathToFileURL2(viteEntry).href);
  } catch {
    return await import("vite");
  }
}
function mergeUserViteConfig(input, userConfig) {
  const merged = { ...input };
  for (const key of SHARED_OPTION_KEYS) {
    if (merged[key] === void 0 && userConfig[key] !== void 0) {
      merged[key] = userConfig[key];
    }
  }
  return merged;
}
function buildNativeDefines(options, extraDefine) {
  const mode = options.dev ? "development" : "production";
  const define = {
    ...extraDefine,
    __DEV__: JSON.stringify(options.dev),
    "process.env.NODE_ENV": JSON.stringify(mode),
    "process.env.EXPO_OS": JSON.stringify(options.platform),
    "import.meta": "globalThis.__ExpoImportMetaRegistry",
    global: "globalThis"
  };
  if (options.babelPreset === "expo") {
    define["process.env.EXPO_SERVER"] = "false";
    define["process.env.EXPO_BASE_URL"] ??= '""';
  }
  for (const [key, value] of Object.entries(options.publicEnv)) {
    const serialized = JSON.stringify(value);
    define[`process.env.${key}`] = serialized;
    define[`import.meta.env.${key}`] = serialized;
  }
  define["import.meta.env.DEV"] = JSON.stringify(options.dev);
  define["import.meta.env.PROD"] = JSON.stringify(!options.dev);
  define["import.meta.env.MODE"] = JSON.stringify(mode);
  return define;
}
function isWebOnlyNativeAlias(key, replacement) {
  const normTarget = replacement.replaceAll("\\", "/");
  return (key === "react-native" || key.startsWith("react-native/")) && (normTarget === "react-native-web" || normTarget.startsWith("react-native-web/") || normTarget.includes("/react-native-web/"));
}
async function readUserConfig(loadViteConfig, root, command) {
  if (loadViteConfig === void 0 || loadViteConfig === true) return loadUserViteNativeConfig(root, command);
  return { alias: {}, define: {}, ...loadViteConfig || void 0 };
}
async function loadUserViteNativeConfig(root, command) {
  const empty = { alias: {}, define: {} };
  const absRoot = resolve7(root);
  if (!USER_VITE_CONFIG_FILES.some((file) => existsSync7(join11(absRoot, file)))) return empty;
  try {
    return await withViteSafeErrorCapture(async () => {
      const { loadConfigFromFile } = await loadVite(absRoot);
      if (!loadConfigFromFile) return empty;
      const result = await loadConfigFromFile(
        { command, mode: command === "serve" ? "development" : "production" },
        void 0,
        absRoot,
        "silent"
      );
      const config = result?.config;
      if (!config) return empty;
      const alias = {};
      const rawAlias = config.resolve?.alias;
      if (Array.isArray(rawAlias)) {
        for (const entry of rawAlias) {
          if (entry && typeof entry.find === "string" && typeof entry.replacement === "string" && !isWebOnlyNativeAlias(entry.find, entry.replacement)) {
            alias[entry.find] = entry.replacement;
          }
        }
      } else if (rawAlias && typeof rawAlias === "object") {
        for (const [k, v] of Object.entries(rawAlias)) {
          if (typeof v === "string" && !isWebOnlyNativeAlias(k, v)) alias[k] = v;
        }
      }
      const define = {};
      if (config.define && typeof config.define === "object") {
        for (const [k, v] of Object.entries(config.define)) {
          if (v !== void 0) define[k] = typeof v === "string" ? v : JSON.stringify(v);
        }
      }
      const extracted = {};
      const plugins = await flattenPlugins(config.plugins);
      for (const plugin of plugins) {
        const opts = plugin._viteNativeOptions;
        if (opts && typeof opts === "object") {
          for (const key of SHARED_OPTION_KEYS) {
            if (opts[key] !== void 0) extracted[key] = opts[key];
          }
          if (opts.alias && typeof opts.alias === "object") {
            Object.assign(alias, opts.alias);
          }
        }
      }
      return {
        ...extracted,
        alias,
        define,
        plugins: plugins.filter(isUserNativePlugin),
        configFiles: [result.path, ...result.dependencies]
      };
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`vite-native: could not load the Vite config in ${absRoot}: ${message}`, { cause: error });
  }
}
function parseDotEnvFile(file) {
  if (!existsSync7(file)) return {};
  const out = {};
  try {
    for (const rawLine of readFileSync6(file, "utf8").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if (val.startsWith('"') && val.endsWith('"') || val.startsWith("'") && val.endsWith("'")) {
        val = val.slice(1, -1);
      }
      if (/^[A-Za-z_$][\w$]*$/.test(key)) out[key] = val;
    }
  } catch {
  }
  return out;
}
function collectPublicEnv(root, extra) {
  const out = {};
  const isPublic = (key) => key.startsWith("EXPO_PUBLIC_") || key.startsWith("PUBLIC_") || key.startsWith("VITE_");
  const dirs = [];
  let cur = root;
  for (let i = 0; i < 3; i++) {
    dirs.unshift(cur);
    const parent = dirname8(cur);
    if (parent === cur) break;
    cur = parent;
  }
  for (const dir of dirs) {
    for (const name of [".env", ".env.local"]) {
      for (const [key, value] of Object.entries(parseDotEnvFile(join11(dir, name)))) {
        if (isPublic(key)) out[key] = value;
      }
    }
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== void 0 && isPublic(key)) out[key] = value;
  }
  if (extra) {
    for (const [key, value] of Object.entries(extra)) out[key] = value;
  }
  return out;
}
var MIN_REACT_NATIVE_MINOR = 84;
function readReactNativeVersion(root) {
  let version;
  try {
    ({ version } = createRequire5(join11(root, "package.json"))("react-native/package.json"));
  } catch {
    return void 0;
  }
  const minor = Number(/^0\.(\d+)\./.exec(version)?.[1]);
  if (minor > 0 && minor < MIN_REACT_NATIVE_MINOR) {
    throw new Error(`vite-native: found React Native ${version}, 0.${MIN_REACT_NATIVE_MINOR}+ is required`);
  }
  return version;
}
function metroDefaults(root, dev, reactNative) {
  try {
    const expo = createRequire5(join11(root, "package.json"))("expo/package.json");
    return {
      sourceExtensions: [".ts", ".tsx", ".mjs", ".js", ".jsx", ".json", ".cjs"],
      exportsFromPackageRoot: Number.parseInt(expo.version, 10) >= 59,
      inlinePlatform: dev ? false : "all",
      babelPreset: "expo"
    };
  } catch {
    const minor = Number(reactNative?.split(".")[1]);
    return {
      sourceExtensions: [".js", ".jsx", ".json", ".ts", ".tsx"],
      exportsFromPackageRoot: minor === 0 || minor >= 89,
      // The preset of 0.89 is the first that also replaces those of `react-native` in development.
      inlinePlatform: dev && minor !== 0 && minor < 89 ? "not-imported" : "react-native",
      babelPreset: "react-native"
    };
  }
}
function resolveNativeOptions(options) {
  validateViteNativeOptions(options);
  const root = resolve7(options.root ?? process.cwd());
  const dev = options.dev ?? false;
  const defaults = metroDefaults(root, dev, readReactNativeVersion(root));
  const singletons = options.singletons ? [.../* @__PURE__ */ new Set([...DEFAULT_SINGLETONS, ...options.singletons])] : [...DEFAULT_SINGLETONS];
  return {
    root,
    platform: options.platform,
    dev,
    entryFile: options.entryFile,
    assetExtensions: options.assetExtensions ?? [],
    treeShakeReactNativeImports: options.treeShakeReactNativeImports ?? !dev,
    maxWorkers: Math.max(1, options.maxWorkers ?? defaultMaxWorkers()),
    fastRefresh: options.fastRefresh ?? true,
    worklets: options.worklets ?? "auto",
    reactCompiler: options.reactCompiler ?? "auto",
    babel: options.babel,
    routerRoot: options.routerRoot,
    routerImportMode: options.routerImportMode ?? "sync",
    css: options.css ?? "ignore",
    stubbedPackages: options.stubbedPackages ?? [],
    stubbedFiles: options.stubbedFiles ?? [],
    stubbedDirectories: options.stubbedDirectories ?? [],
    singletons,
    resolve: {
      conditions: ["react-native", ...options.resolve?.conditions ?? []],
      mainFields: options.resolve?.mainFields ?? ["react-native", "browser", "main"],
      exportsFromPackageRoot: options.resolve?.exportsFromPackageRoot ?? defaults.exportsFromPackageRoot,
      extraNodeModules: options.resolve?.extraNodeModules ?? {}
    },
    sourceExtensions: defaults.sourceExtensions,
    inlinePlatform: defaults.inlinePlatform,
    babelPreset: defaults.babelPreset,
    publicEnv: collectPublicEnv(root, options.env),
    cacheDir: options.cacheDir ?? join11(root, ".vite-native", "cache"),
    resetCache: options.resetCache ?? false,
    adapter: options.adapter ?? reactNativeAdapter()
  };
}

// src/core/packages.ts
import { existsSync as existsSync8, readFileSync as readFileSync7 } from "node:fs";
import { basename as basename3, dirname as dirname9, extname as extname2, isAbsolute as isAbsolute3, join as join12, relative as relative4, resolve as resolve8 } from "node:path";
function aliasFields(options) {
  return options.resolve.mainFields.filter((field) => field !== "main" && field !== "module").map((field) => [field]);
}
function lookupPackageAliasField(spec, importer, extensions, mainFields, cache) {
  if (!importer || importer.startsWith("\0")) return void 0;
  let dir = dirname9(importer);
  let entry;
  const visited = [];
  for (let depth = 0; depth < 8; depth++) {
    if (cache.has(dir)) {
      entry = cache.get(dir);
      break;
    }
    visited.push(dir);
    const manifest = join12(dir, "package.json");
    if (existsSync8(manifest)) {
      try {
        const pkg = JSON.parse(readFileSync7(manifest, "utf8"));
        const merged = {};
        for (const field of mainFields.map((name) => pkg[name]).reverse()) {
          if (field && typeof field === "object" && !Array.isArray(field)) {
            for (const [k, v] of Object.entries(field)) {
              if (v === false || typeof v === "string") merged[k] = v;
            }
          }
        }
        entry = Object.keys(merged).length > 0 ? { dir, map: merged } : null;
      } catch {
        entry = null;
      }
      break;
    }
    const parent = dirname9(dir);
    if (parent === dir) {
      entry = null;
      break;
    }
    dir = parent;
  }
  const resolvedEntry = entry ?? null;
  for (const d of visited) cache.set(d, resolvedEntry);
  if (!resolvedEntry) return void 0;
  const { dir: pkgDir, map } = resolvedEntry;
  let mapped;
  if (spec.startsWith("./") || spec.startsWith("../")) {
    const absTarget = resolve8(dirname9(importer), spec);
    const rel = relative4(pkgDir, absTarget).replaceAll("\\", "/");
    if (!rel.startsWith("..")) {
      const normalized = `./${rel}`;
      const candidates = [normalized];
      if (!extname2(normalized)) {
        candidates.push(`${normalized}.js`, `${normalized}.ts`, `${normalized}.cjs`, `${normalized}.mjs`);
      } else {
        candidates.push(normalized.slice(0, -extname2(normalized).length));
      }
      for (const key of candidates) {
        if (key in map) {
          mapped = map[key];
          break;
        }
      }
    }
  } else if (spec in map) {
    mapped = map[spec];
  }
  if (mapped === void 0) return void 0;
  if (mapped === false) return { kind: "empty" };
  if (mapped.startsWith("./") || mapped.startsWith("../")) {
    const targetFile = resolveWithPlatformExtensions(resolve8(pkgDir, mapped), extensions);
    if (!targetFile || realOr(targetFile) === realOr(importer)) return void 0;
    return { kind: "file", path: targetFile };
  }
  return { kind: "specifier", specifier: mapped };
}
function splitSpecifier(specifier) {
  const [, name = "", subpath = ""] = /^((?:@[^/]+\/)?[^/]+)(?:\/(.*))?$/.exec(specifier) ?? [];
  return { name, subpath };
}
var PackageResolver = class {
  resolvers;
  manifests = /* @__PURE__ */ new Map();
  maps = /* @__PURE__ */ new Map();
  extensions;
  options;
  constructor(options) {
    this.options = options;
    this.extensions = platformExtensions(options);
    const Resolver = loadOxc(options.root)?.ResolverFactory;
    if (!Resolver) throw new Error("vite-native: could not load Rolldown, which comes with Vite 8");
    const create = (kind, fields2) => new Resolver({
      extensions: [...this.extensions],
      mainFields: [...options.resolve.mainFields],
      aliasFields: fields2,
      conditionNames: ["default", kind, ...options.resolve.conditions]
    });
    const both = (fields2) => ({ import: create("import", fields2), require: create("require", fields2) });
    const fields = aliasFields(options);
    const exact = both(fields);
    const vite = create(
      "import",
      fields.filter(([field]) => field === "browser")
    );
    this.resolvers = { ordinary: options.dev ? { import: vite, require: vite } : exact, exact, withoutMaps: both([]) };
  }
  /** `answer` is only replaced when it is the ordinary one, and not that of a plugin or an alias. */
  correct(answer, specifier, importer, kind) {
    const { ordinary, exact, withoutMaps } = this.resolvers;
    const directory = dirname9(realOr(importer));
    const isOrdinary = !answer || ordinary[kind].sync(directory, specifier).path === answer.id;
    if (!isOrdinary) return answer;
    const found = specifier.startsWith("#") ? void 0 : this.findPackage(specifier, directory);
    const hasExports = found?.manifest.exports != null;
    const { exportsFromPackageRoot } = this.options.resolve;
    let path;
    if (!hasExports || exportsFromPackageRoot) path = exact[kind].sync(directory, specifier).path;
    else if (!this.hasNestedManifest(found)) {
      path = found.subpath && this.mapFile(`./${found.subpath}`, found.directory) || withoutMaps[kind].sync(directory, specifier).path;
    }
    path ??= found && this.findPlainFile(join12(found.directory, found.subpath));
    return !path || path === answer?.id ? answer : { id: path };
  }
  /** What `resolve.extraNodeModules` has for a package that is not installed. */
  resolveExtra(specifier, kind) {
    const { name, subpath } = splitSpecifier(specifier);
    const extra = this.options.resolve.extraNodeModules[name]?.replaceAll("\\", "/");
    if (!extra) return null;
    const installed = /^(.*)\/node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(extra);
    if (!installed && isAbsolute3(extra)) {
      const file = this.findPlainFile(join12(extra, subpath));
      return file ? { id: file } : null;
    }
    const [, parent, target] = installed ?? ["", this.options.root, extra];
    return this.correct(null, subpath ? `${target}/${subpath}` : target, join12(parent, "package.json"), kind);
  }
  clear() {
    this.manifests.clear();
    this.maps.clear();
    for (const { import: a, require: b } of Object.values(this.resolvers)) {
      a.clearCache();
      b.clearCache();
    }
  }
  readManifest(directory) {
    let manifest = this.manifests.get(directory);
    if (manifest === void 0) {
      const file = join12(directory, "package.json");
      manifest = isFile(file) ? JSON.parse(readFileSync7(file, "utf8")) : null;
      this.manifests.set(directory, manifest);
    }
    return manifest;
  }
  findPackage(specifier, from) {
    const { name, subpath } = splitSpecifier(specifier);
    if (!name) return void 0;
    for (const start of [from, this.options.root]) {
      for (let parent = start; ; parent = dirname9(parent)) {
        const directory = join12(parent, "node_modules", name);
        const manifest = this.readManifest(directory);
        if (manifest) return { directory: realOr(directory), manifest, subpath };
        if (parent === dirname9(parent)) break;
      }
    }
    return void 0;
  }
  hasNestedManifest({ directory, subpath }) {
    for (let nested = join12(directory, subpath); nested !== directory; nested = dirname9(nested)) {
      if (this.readManifest(nested)) return true;
    }
    return false;
  }
  findPlainFile(target) {
    const manifest = this.readManifest(target);
    const main = manifest && this.options.resolve.mainFields.map((field) => manifest[field]).find((v) => v && typeof v === "string");
    const path = manifest ? join12(target, main ?? "index") : target;
    const file = resolveWithPlatformExtensions(path, this.extensions);
    if (!file) return void 0;
    return this.mapFile(`./${basename3(file)}`, dirname9(file)) ?? file;
  }
  mapFile(path, directory) {
    const importer = join12(directory, "package.json");
    const { mainFields } = this.options.resolve;
    const mapped = lookupPackageAliasField(path, importer, this.extensions, mainFields, this.maps);
    return mapped?.kind === "file" ? mapped.path : void 0;
  }
};

// src/core/resolve.ts
import { readFileSync as readFileSync9 } from "node:fs";
import { createRequire as createRequire6 } from "node:module";
import { dirname as dirname11, extname as extname3, isAbsolute as isAbsolute4, join as join14, relative as relative5, resolve as resolve10, sep as sep4 } from "node:path";

// src/core/shared-resolutions.ts
import { existsSync as existsSync9, readFileSync as readFileSync8 } from "node:fs";
import { basename as basename4, dirname as dirname10, join as join13, resolve as resolve9 } from "node:path";
var SCOPE_MARKERS = ["package.json", "node_modules", "tsconfig.json", "jsconfig.json"];
var SharedResolutions = class {
  answers = /* @__PURE__ */ new Map();
  scopes = /* @__PURE__ */ new Map();
  /** Undefined when the answer must not be shared. */
  key(source, importer, kind) {
    if (!importer || importer.startsWith("\0") || source.startsWith("\0") || source.includes("?")) return void 0;
    const dir = dirname10(importer);
    const scope = this.scopeOf(dir);
    if (scope === null) return void 0;
    let target = source;
    if (/^\.\.?(?:\/|$)/.test(source)) {
      target = resolve9(dir, source) + (/(?:^|\/)\.{0,2}$/.test(source) ? "/" : "");
    }
    return `${kind}\0${scope}\0${target}`;
  }
  get(key, importer) {
    const answer = this.answers.get(key);
    return answer && !mayBeVariantOf(importer, answer) ? answer : void 0;
  }
  set(key, importer, answer) {
    if (answer && !mayBeVariantOf(importer, answer)) this.answers.set(key, answer);
  }
  /** The nearest folder that can influence how imports resolve, or null if that depends on the file itself. */
  scopeOf(dir) {
    const known = this.scopes.get(dir);
    if (known !== void 0) return known;
    const parent = dirname10(dir);
    const isScope = parent === dir || basename4(parent) === "node_modules" || SCOPE_MARKERS.some((name) => existsSync9(join13(dir, name)));
    const scope = isScope ? hasProjectReferences(dir) ? null : dir : this.scopeOf(parent);
    this.scopes.set(dir, scope);
    return scope;
  }
};
function hasProjectReferences(dir) {
  try {
    return readFileSync8(join13(dir, "tsconfig.json"), "utf8").includes('"references"');
  } catch {
    return false;
  }
}
function mayBeVariantOf(importer, answer) {
  const id = typeof answer === "string" ? answer : answer.id;
  const name = basename4(importer);
  const stem = importer.slice(0, importer.length - name.length) + (name.split(".")[0] ?? name);
  return id.startsWith(stem) && /^(?:$|[./\\])/.test(id.slice(stem.length));
}

// src/core/resolve.ts
var VIRTUAL_ENTRY = "\0vite-native:entry";
var VIRTUAL_EMPTY = "\0vite-native:empty";
var VIRTUAL_STUB_PREFIX = "\0vite-native:stub:";
var VIRTUAL_ASSET_PREFIX = "\0vite-native:asset:";
var VIRTUAL_RAW_PREFIX = "\0vite-native:raw:";
var isInPackage = (moduleName, name) => moduleName === name || moduleName.startsWith(`${name}/`);
function esmStubSource(name, message) {
  const errorText = message || `${name} is stubbed in this native bundle`;
  return `const fail = () => { throw new Error(${JSON.stringify(errorText)}); };
const stub = new Proxy(function () {}.bind(null), {
  get: (_target, key) => (key === "__esModule" ? true : key === "default" ? stub : typeof key === "symbol" ? undefined : fail()),
  apply: fail,
  construct: fail,
  has: () => false,
  ownKeys: () => [],
  getOwnPropertyDescriptor: () => undefined,
});
export default stub;
`;
}
function stripScriptQuery(id) {
  const [path = id, query] = id.split("?", 2);
  return !query || /^(?:v|t)=/.test(query) || /\.(?:[cm]?[jt]sx?|json|css)$/.test(path) ? path : id;
}
function applyFileAliasPrefix(spec, alias, root) {
  for (const [find, replacement] of Object.entries(alias)) {
    if (!isAbsolute4(replacement) && !replacement.startsWith(".")) continue;
    const base = isAbsolute4(replacement) ? replacement : resolve10(root, replacement);
    if (spec === find) return base;
    const prefix = find.endsWith("/") ? find : `${find}/`;
    if (spec.startsWith(prefix)) return join14(base, spec.slice(prefix.length));
  }
  return void 0;
}
function applyPackageAlias(spec, alias) {
  const bare = spec.startsWith("node:") ? spec.slice(5) : spec;
  for (const [find, replacement] of Object.entries(alias)) {
    if (isAbsolute4(replacement) || replacement.startsWith(".")) continue;
    if (spec === find || bare === find) return replacement;
    const prefix = find.endsWith("/") ? find : `${find}/`;
    if (spec.startsWith(prefix)) return `${replacement}/${spec.slice(prefix.length)}`;
  }
  return void 0;
}
function createNativeResolvePlugin(options, alias = {}, otherResolvers = { before: false, after: false }) {
  const appPkgAnchor = join14(options.root, "package.json");
  const requireFromApp = createRequire6(appPkgAnchor);
  let reactNativeRoot;
  let requireFromRn;
  try {
    reactNativeRoot = dirname11(requireFromApp.resolve("react-native/package.json"));
    requireFromRn = createRequire6(join14(reactNativeRoot, "package.json"));
  } catch {
  }
  const assetExts = createAssetExtensionSet(options.assetExtensions);
  const extensions = platformExtensions(options);
  const hmrClientPath = options.adapter.hmrClientPath?.(options);
  const normalizedAppRoot = realOr(options.root).replaceAll("\\", "/");
  const normalizedPkgRoot = realOr(packageRoot).replaceAll("\\", "/");
  const withoutExt = (p) => p.replace(/\.[cm]?[jt]sx?$/, "");
  const stubbedFiles = /* @__PURE__ */ new Map();
  for (const file of options.stubbedFiles)
    stubbedFiles.set(withoutExt(resolve10(file)), relative5(options.root, withoutExt(resolve10(file))));
  const stubbedDirs = options.stubbedDirectories.map((dir) => ({
    prefix: resolve10(dir).replace(/[\\/]+$/, "") + sep4,
    label: `${relative5(options.root, resolve10(dir))}/`
  }));
  const assets = /* @__PURE__ */ new Map();
  const stubContents = /* @__PURE__ */ new Map();
  const pkgAliasCache = /* @__PURE__ */ new Map();
  const dirEntriesCache = /* @__PURE__ */ new Map();
  const realPathCache = /* @__PURE__ */ new Map();
  const cachedRealOr = (p) => {
    let hit = realPathCache.get(p);
    if (hit === void 0) {
      hit = realOr(p);
      realPathCache.set(p, hit);
    }
    return hit;
  };
  const registerStub = (name) => {
    const id = `${VIRTUAL_STUB_PREFIX}${name}`;
    if (!stubContents.has(id)) stubContents.set(id, esmStubSource(name, options.adapter.stubMessage?.(name, options)));
    return id;
  };
  const isSingleton = (spec) => options.singletons.some((pkg) => spec === pkg || spec.startsWith(`${pkg}/`));
  const replacedHmrClient = (file) => {
    if (!file.replaceAll("\\", "/").endsWith("react-native/Libraries/Utilities/HMRClient.js")) return void 0;
    if (hmrClientPath || options.dev) return hmrClientPath;
    const shim = join14(dirname11(file), "HMRClientProdShim.js");
    return isFile(shim) ? shim : void 0;
  };
  const packages = new PackageResolver(options);
  const context = {
    assets,
    assetExtensions: assetExts,
    invalidateCaches() {
      dirEntriesCache.clear();
      realPathCache.clear();
      packages.clear();
      pkgAliasCache.clear();
      options.adapter.invalidateCaches?.();
    }
  };
  const shared = options.dev || otherResolvers.after ? void 0 : new SharedResolutions();
  const replaceFile = (answer, importer) => {
    if (!answer || !options.adapter.resolveFile || typeof answer === "object" && answer.external) return answer;
    const file = (typeof answer === "string" ? answer : answer.id).split("?")[0];
    if (file.startsWith("\0")) return answer;
    return options.adapter.resolveFile(file, importer, options) ?? answer;
  };
  const plugin = {
    name: "vite-native:resolve",
    enforce: "pre",
    resolveId(source, importer, resolveOpts) {
      const request = { isRenamed: false };
      const resolveIt = () => resolveModule.call(this, source, importer, resolveOpts, request);
      const resolveAlone = () => resolveIt().then((result) => replaceFile(result, importer));
      if (!shared || !importer) return resolveAlone();
      const { kind, attributes = {} } = resolveOpts;
      const isPlain = !resolveOpts.isEntry && !resolveOpts.custom && Object.keys(attributes).length === 0;
      const key = isPlain ? shared.key(source, importer, kind) : void 0;
      if (!key) return resolveAlone();
      const answer = shared.get(key, importer);
      if (answer && !options.adapter.resolveId?.(source, importer, options)) return replaceFile(answer, importer);
      return resolveIt().then((result) => {
        if (result && !(request.isRenamed && otherResolvers.before))
          shared.set(key, importer, result);
        return replaceFile(result, importer);
      });
    },
    load: {
      filter: { id: /^\0vite-native:/ },
      async handler(id) {
        if (id === VIRTUAL_EMPTY) return "module.exports = {};\n";
        if (id === VIRTUAL_ENTRY) return options.adapter.virtualEntry(options);
        if (id.startsWith(VIRTUAL_STUB_PREFIX)) {
          return stubContents.get(id) ?? esmStubSource(id.slice(VIRTUAL_STUB_PREFIX.length));
        }
        if (id.startsWith(VIRTUAL_ASSET_PREFIX)) {
          const canonical = id.slice(VIRTUAL_ASSET_PREFIX.length);
          const asset = assets.get(canonical);
          if (!asset) throw new Error(`vite-native: missing discovered asset for ${canonical}`);
          return toLoadResult(assetModuleSource(asset), "js");
        }
        if (id.startsWith(VIRTUAL_RAW_PREFIX)) {
          const filePath = id.slice(VIRTUAL_RAW_PREFIX.length);
          return toLoadResult(`export default ${JSON.stringify(readFileSync9(filePath, "utf8"))};
`, "js");
        }
        const adapterLoaded = await options.adapter.load?.(id, options);
        if (adapterLoaded !== void 0 && adapterLoaded !== null) return adapterLoaded;
        return null;
      }
    }
  };
  async function resolveModule(...[source, importer, resolveOpts, request]) {
    if (source.startsWith("\0vite-native:")) return source;
    if (source === "virtual:vite-native/entry") return VIRTUAL_ENTRY;
    const adapterHit = await options.adapter.resolveId?.(source, importer, options);
    if (adapterHit) return adapterHit;
    const qIdx = source.indexOf("?");
    if (qIdx >= 0) {
      const params = new URLSearchParams(source.slice(qIdx + 1));
      if (params.has("raw")) {
        const bareSource = source.slice(0, qIdx);
        const candidate = isAbsolute4(bareSource) ? bareSource : importer && !importer.startsWith("\0") && (bareSource.startsWith("./") || bareSource.startsWith("../")) ? resolve10(dirname11(importer), bareSource) : void 0;
        if (candidate && isFile(candidate)) return `${VIRTUAL_RAW_PREFIX}${candidate}`;
        const viaResolve = await this.resolve(bareSource, importer, { ...resolveOpts, skipSelf: true });
        const clean = viaResolve?.id.split("?")[0];
        if (clean && !clean.startsWith("\0") && isFile(clean)) return `${VIRTUAL_RAW_PREFIX}${clean}`;
      }
    }
    let moduleName = source;
    const aliasedPkg = applyPackageAlias(moduleName, alias);
    if (aliasedPkg && (!importer || !importer.includes(`/node_modules/${aliasedPkg}/`))) {
      moduleName = aliasedPkg;
    }
    const pkgAlias = lookupPackageAliasField(
      moduleName,
      importer,
      extensions,
      options.resolve.mainFields,
      pkgAliasCache
    );
    if (pkgAlias?.kind === "empty") return VIRTUAL_EMPTY;
    if (pkgAlias?.kind === "file") return pkgAlias.path;
    if (pkgAlias?.kind === "specifier") moduleName = pkgAlias.specifier;
    request.isRenamed = moduleName !== source;
    const stubbedPkg = options.stubbedPackages.find((name) => isInPackage(moduleName, name));
    if (stubbedPkg !== void 0) return registerStub(stubbedPkg);
    if (stubbedFiles.size > 0 && importer && (moduleName.startsWith("./") || moduleName.startsWith("../"))) {
      const key = withoutExt(resolve10(dirname11(importer), moduleName));
      const label = stubbedFiles.get(key);
      if (label !== void 0) return registerStub(label);
    }
    if (moduleName === "react-native/Libraries/Utilities/HMRClient" || moduleName === "react-native/Libraries/Utilities/HMRClient.js" || moduleName === "@expo/metro/metro-runtime/modules/HMRClient" || moduleName === "metro-runtime/src/modules/HMRClient") {
      if (hmrClientPath) return hmrClientPath;
      if (!options.dev && (moduleName === "@expo/metro/metro-runtime/modules/HMRClient" || moduleName === "metro-runtime/src/modules/HMRClient")) {
        return VIRTUAL_EMPTY;
      }
    }
    if (moduleName.startsWith("@react-native/js-polyfills/")) {
      if (requireFromRn) {
        try {
          return requireFromRn.resolve(moduleName);
        } catch {
        }
      }
      return requireFromApp.resolve(moduleName);
    }
    if (reactNativeRoot) {
      if (moduleName === "react-native" && !("react-native" in alias)) {
        const hit = resolveWithPlatformExtensions(
          join14(reactNativeRoot, "index"),
          extensions,
          void 0,
          dirEntriesCache,
          cachedRealOr
        );
        if (hit) return hit;
      }
      if (moduleName === "react-native/asset-registry") {
        const hit = resolveWithPlatformExtensions(
          join14(reactNativeRoot, "src/asset-registry"),
          extensions,
          void 0,
          dirEntriesCache,
          cachedRealOr
        );
        if (hit) return hit;
        return requireFromRn?.resolve("@react-native/assets-registry/registry");
      }
      if (moduleName.startsWith("react-native/Libraries/") || moduleName.startsWith("react-native/src/")) {
        const subpath = moduleName.slice("react-native/".length);
        const hit = resolveWithPlatformExtensions(
          join14(reactNativeRoot, subpath),
          extensions,
          void 0,
          dirEntriesCache,
          cachedRealOr
        );
        if (hit) {
          return replacedHmrClient(hit) ?? hit;
        }
      }
    }
    if (isAssetPath(moduleName, assetExts)) {
      const candidatePath = isAbsolute4(moduleName) ? moduleName : importer && !importer.startsWith("\0") && (moduleName.startsWith("./") || moduleName.startsWith("../")) ? resolve10(dirname11(importer), moduleName) : applyFileAliasPrefix(moduleName, alias, options.root);
      if (candidatePath) {
        const discovered = discoverAsset(candidatePath, options.root, options.platform);
        if (discovered) {
          assets.set(discovered.canonicalPath, discovered);
          return `${VIRTUAL_ASSET_PREFIX}${discovered.canonicalPath}`;
        }
      }
    }
    const isBare = !moduleName.startsWith(".") && !isAbsolute4(moduleName) && !moduleName.startsWith("#") && !moduleName.startsWith("$");
    let resolved = null;
    let failure;
    const kind = resolveOpts.kind === "require-call" ? "require" : "import";
    const packageName = moduleName.replace(/^node:/, "");
    const resolveFrom = async (from) => {
      let answer = null;
      try {
        answer = await this.resolve(moduleName, from, { ...resolveOpts, skipSelf: true });
      } catch (error) {
        failure = error;
      }
      if (!(isBare || moduleName.startsWith("#")) || !from || from.startsWith("\0")) return answer;
      if (!answer?.external) return packages.correct(answer, moduleName, from, kind);
      return packages.correct(null, packageName, from, kind) ?? answer;
    };
    if (isBare) {
      const pinToApp = !importer || importer.startsWith("\0") || isSingleton(moduleName) || (() => {
        const normImp = cachedRealOr(importer).replaceAll("\\", "/");
        const outsideApp = !normImp.startsWith(`${normalizedAppRoot}/`) || normImp.startsWith(`${normalizedPkgRoot}/`);
        const inNodeModules = normImp.includes("/node_modules/") && !normImp.startsWith(`${normalizedPkgRoot}/`);
        return outsideApp && !inNodeModules;
      })();
      if (pinToApp) {
        resolved = await resolveFrom(appPkgAnchor);
      }
    }
    if (!resolved) {
      resolved = await resolveFrom(importer);
    }
    if (!resolved) {
      const aliasedPath = applyFileAliasPrefix(moduleName, alias, options.root);
      if (aliasedPath) {
        const platHit = resolveWithPlatformExtensions(aliasedPath, extensions, importer, dirEntriesCache, cachedRealOr);
        if (platHit) resolved = { id: platHit, external: false };
      } else if (moduleName.startsWith("./") || moduleName.startsWith("../") || isAbsolute4(moduleName)) {
        const base = isAbsolute4(moduleName) ? moduleName : importer && !importer.startsWith("\0") ? resolve10(dirname11(importer), moduleName) : void 0;
        const platHit = base ? resolveWithPlatformExtensions(base, extensions, importer, dirEntriesCache, cachedRealOr) : void 0;
        if (platHit) resolved = { id: platHit, external: false };
      }
    }
    if ((!resolved || resolved.external) && isBare)
      resolved = packages.resolveExtra(packageName, kind) ?? await resolveFrom(appPkgAnchor) ?? resolved;
    if (!resolved && failure) throw failure;
    if (!resolved || resolved.external) return resolved;
    let cleanPath = resolved.id.split("?")[0] ?? resolved.id;
    if (cleanPath.startsWith("\0")) return resolved;
    if (stripScriptQuery(resolved.id) !== cleanPath && !isAssetPath(resolved.id, assetExts)) return resolved;
    if (!isFileExactCase(cleanPath, dirEntriesCache)) {
      const ext = extname3(cleanPath);
      const stem = ext ? cleanPath.slice(0, -ext.length) : cleanPath;
      const exactHit = resolveWithPlatformExtensions(stem, extensions, importer, dirEntriesCache, cachedRealOr);
      cleanPath = exactHit ?? cachedRealOr(cleanPath);
    }
    if (isAssetPath(cleanPath, assetExts)) {
      const discovered = discoverAsset(cleanPath, options.root, options.platform);
      if (discovered) {
        assets.set(discovered.canonicalPath, discovered);
        return `${VIRTUAL_ASSET_PREFIX}${discovered.canonicalPath}`;
      }
    }
    const fileLabel = stubbedFiles.get(withoutExt(cleanPath));
    if (fileLabel !== void 0) return registerStub(fileLabel);
    for (const dir of stubbedDirs) {
      if (cleanPath.startsWith(dir.prefix)) return registerStub(dir.label);
    }
    const hmrClient = replacedHmrClient(cleanPath);
    if (hmrClient) return hmrClient;
    return cleanPath === resolved.id ? resolved : cleanPath;
  }
  return { plugin, context };
}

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
    const named2 = shiftFirstSegment(text, /* @__PURE__ */ new Map([[4, change(3)]]));
    if (named2 !== void 0) {
      text = named2;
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

// src/core/transform.ts
import { createRequire as createRequire8 } from "node:module";
import { join as join16 } from "node:path";

// src/core/async-rest.ts
function findAsyncRestPatterns(code, id, projectRoot) {
  const parsed = parseAstSync(code, id, { sourceType: "unambiguous", allowReturnOutsideFunction: true, projectRoot });
  const edits = [];
  if (!parsed) return edits;
  walkAst(parsed.program, (node) => {
    if (node.type !== "ArrowFunctionExpression" || !node.async) return;
    const params = node.params;
    const rest = params.at(-1);
    if (rest?.type !== "RestElement") return;
    const pattern = rest.argument;
    if (pattern.type !== "ObjectPattern" && pattern.type !== "ArrayPattern") return;
    const [start, end] = [node.start, node.end];
    const names = params.slice(0, -1).map((_, index) => `$${index}`);
    const optional = params.findIndex((param) => param.type === "AssignmentPattern");
    const outer = names.map((name, index) => index === optional ? `${name} = void 0` : name);
    edits.push(
      { start, end: start, text: `async (${[...outer, "...$rest"].join(", ")}) => (` },
      { start: rest.start, end: pattern.start, text: "" },
      { start: end, end, text: `)(${[...names, "$rest"].join(", ")})` }
    );
  });
  return edits;
}

// src/core/class-fields.ts
var FIELD_TYPES = /* @__PURE__ */ new Set(["PropertyDefinition", "ClassProperty"]);
function rewriteParameterProperties(classNode, code, edits) {
  const members = classNode.body.body;
  const method = members.find((member) => member.kind === "constructor" && member.value?.body);
  const fn = method?.value;
  const properties = (fn?.params ?? []).filter((param) => param.type === "TSParameterProperty");
  if (!fn || properties.length === 0) return;
  const body = fn.body;
  let insertAt = body.start + 1;
  if (classNode.superClass) {
    const superCall = body.body.find((statement) => {
      const call = statement.expression;
      return call?.type === "CallExpression" && call.callee.type === "Super";
    });
    if (!superCall) return;
    insertAt = superCall.end;
  }
  let assignments = "";
  for (const property of properties) {
    const parameter = property.parameter;
    const target = parameter.type === "AssignmentPattern" ? parameter.left : parameter;
    if (property.decorators?.length) return;
    assignments += `this.${target.name} = ${target.name};`;
  }
  for (const property of properties) {
    edits.push({ start: property.start, end: property.parameter.start, text: "" });
  }
  edits.push({ start: insertAt, end: insertAt, text: `;${assignments}`.slice(code[insertAt - 1] === "{" ? 1 : 0) });
}
function analyzeClassFields(code, id, projectRoot) {
  const parsed = parseAstSync(code, id, { sourceType: "unambiguous", allowReturnOutsideFunction: true, projectRoot });
  const result = { hasClass: false, hasDecorators: false, edits: [] };
  if (!parsed) return result;
  walkAst(parsed.program, (node) => {
    if (node.type === "ClassDeclaration" || node.type === "ClassExpression") {
      result.hasClass = true;
      if (parsed.engine === "oxc") rewriteParameterProperties(node, code, result.edits);
    }
    if (node.decorators?.length) result.hasDecorators = true;
    if (!FIELD_TYPES.has(node.type) || node.value || node.declare) return;
    if (node.key.type.startsWith("Private") || node.decorators?.length) return;
    result.edits.push({ start: node.start, end: node.end, text: ";" });
  });
  return result;
}

// src/core/rn-imports.ts
import { existsSync as existsSync10 } from "node:fs";
import { createRequire as createRequire7 } from "node:module";
import { dirname as dirname12, join as join15, resolve as resolve11 } from "node:path";
var def = (path) => ({ path, exportKind: "default" });
var ns = (path) => ({ path, exportKind: "namespace" });
var named = (path, exportName) => ({ path, exportKind: exportName });
var RN_SYMBOL_IMPORTS = {
  ActivityIndicator: def("react-native/Libraries/Components/ActivityIndicator/ActivityIndicator"),
  Button: def("react-native/Libraries/Components/Button"),
  EventEmitter: def("react-native/Libraries/vendor/emitter/EventEmitter"),
  FlatList: def("react-native/Libraries/Lists/FlatList"),
  Image: def("react-native/Libraries/Image/Image"),
  ImageBackground: def("react-native/Libraries/Image/ImageBackground"),
  KeyboardAvoidingView: def("react-native/Libraries/Components/Keyboard/KeyboardAvoidingView"),
  Modal: def("react-native/Libraries/Modal/Modal"),
  Pressable: def("react-native/Libraries/Components/Pressable/Pressable"),
  RefreshControl: def("react-native/Libraries/Components/RefreshControl/RefreshControl"),
  SafeAreaView: def("react-native/Libraries/Components/SafeAreaView/SafeAreaView"),
  ScrollView: def("react-native/Libraries/Components/ScrollView/ScrollView"),
  SectionList: def("react-native/Libraries/Lists/SectionList"),
  StatusBar: def("react-native/Libraries/Components/StatusBar/StatusBar"),
  Switch: def("react-native/Libraries/Components/Switch/Switch"),
  Text: def("react-native/Libraries/Text/Text"),
  TextInput: def("react-native/Libraries/Components/TextInput/TextInput"),
  TouchableHighlight: def("react-native/Libraries/Components/Touchable/TouchableHighlight"),
  TouchableNativeFeedback: def("react-native/Libraries/Components/Touchable/TouchableNativeFeedback"),
  TouchableOpacity: def("react-native/Libraries/Components/Touchable/TouchableOpacity"),
  TouchableWithoutFeedback: def("react-native/Libraries/Components/Touchable/TouchableWithoutFeedback"),
  View: def("react-native/Libraries/Components/View/View"),
  VirtualizedList: def("react-native/Libraries/Lists/VirtualizedList"),
  VirtualizedSectionList: def("react-native/Libraries/Lists/VirtualizedSectionList"),
  unstable_NativeText: named("react-native/Libraries/Text/TextNativeComponent", "NativeText"),
  unstable_NativeView: def("react-native/Libraries/Components/View/ViewNativeComponent"),
  unstable_TextAncestorContext: def("react-native/Libraries/Text/TextAncestorContext"),
  AccessibilityInfo: def("react-native/Libraries/Components/AccessibilityInfo/AccessibilityInfo"),
  ActionSheetIOS: def("react-native/Libraries/ActionSheetIOS/ActionSheetIOS"),
  Alert: def("react-native/Libraries/Alert/Alert"),
  Animated: def("react-native/Libraries/Animated/Animated"),
  Appearance: ns("react-native/Libraries/Utilities/Appearance"),
  AppRegistry: named("react-native/Libraries/ReactNative/AppRegistry", "AppRegistry"),
  AppState: def("react-native/Libraries/AppState/AppState"),
  AssetRegistry: named("react-native/src/private/assets/AssetRegistry", "AssetRegistry"),
  BackHandler: def("react-native/Libraries/Utilities/BackHandler"),
  codegenNativeCommands: def("react-native/Libraries/Utilities/codegenNativeCommands"),
  codegenNativeComponent: def("react-native/Libraries/Utilities/codegenNativeComponent"),
  DeviceEventEmitter: def("react-native/Libraries/EventEmitter/RCTDeviceEventEmitter"),
  DeviceInfo: def("react-native/Libraries/Utilities/DeviceInfo"),
  DevSettings: def("react-native/Libraries/Utilities/DevSettings"),
  Dimensions: def("react-native/Libraries/Utilities/Dimensions"),
  DynamicColorIOS: named("react-native/Libraries/StyleSheet/PlatformColorValueTypesIOS", "DynamicColorIOS"),
  Easing: def("react-native/Libraries/Animated/Easing"),
  findNodeHandle: named("react-native/Libraries/ReactNative/RendererProxy", "findNodeHandle"),
  I18nManager: def("react-native/Libraries/ReactNative/I18nManager"),
  Keyboard: def("react-native/Libraries/Components/Keyboard/Keyboard"),
  LayoutAnimation: def("react-native/Libraries/LayoutAnimation/LayoutAnimation"),
  Linking: def("react-native/Libraries/Linking/Linking"),
  LogBox: def("react-native/Libraries/LogBox/LogBox"),
  NativeAppEventEmitter: def("react-native/Libraries/EventEmitter/RCTNativeAppEventEmitter"),
  NativeComponentRegistry: ns("react-native/Libraries/NativeComponent/NativeComponentRegistry"),
  NativeEventEmitter: def("react-native/Libraries/EventEmitter/NativeEventEmitter"),
  NativeModules: def("react-native/Libraries/BatchedBridge/NativeModules"),
  Networking: def("react-native/Libraries/Network/RCTNetworking"),
  PanResponder: def("react-native/Libraries/Interaction/PanResponder"),
  PermissionsAndroid: def("react-native/Libraries/PermissionsAndroid/PermissionsAndroid"),
  PixelRatio: def("react-native/Libraries/Utilities/PixelRatio"),
  Platform: def("react-native/Libraries/Utilities/Platform"),
  PlatformColor: named("react-native/Libraries/StyleSheet/PlatformColorValueTypes", "PlatformColor"),
  processColor: def("react-native/Libraries/StyleSheet/processColor"),
  registerCallableModule: def("react-native/Libraries/Core/registerCallableModule"),
  requireNativeComponent: def("react-native/Libraries/ReactNative/requireNativeComponent"),
  ReactNativeVersion: def("react-native/Libraries/Core/ReactNativeVersion"),
  RootTagContext: named("react-native/Libraries/ReactNative/RootTag", "RootTagContext"),
  Settings: def("react-native/Libraries/Settings/Settings"),
  Share: def("react-native/Libraries/Share/Share"),
  StyleSheet: def("react-native/Libraries/StyleSheet/StyleSheet"),
  Systrace: ns("react-native/Libraries/Performance/Systrace"),
  ToastAndroid: def("react-native/Libraries/Components/ToastAndroid/ToastAndroid"),
  TurboModuleRegistry: ns("react-native/Libraries/TurboModule/TurboModuleRegistry"),
  UIManager: def("react-native/Libraries/ReactNative/UIManager"),
  useAnimatedColor: def("react-native/Libraries/Animated/useAnimatedColor"),
  useAnimatedValue: def("react-native/Libraries/Animated/useAnimatedValue"),
  useAnimatedValueXY: def("react-native/Libraries/Animated/useAnimatedValueXY"),
  useAppState: def("react-native/Libraries/AppState/useAppState"),
  useColorScheme: def("react-native/Libraries/Utilities/useColorScheme"),
  usePressability: def("react-native/Libraries/Pressability/usePressability"),
  useWindowDimensions: def("react-native/Libraries/Utilities/useWindowDimensions"),
  Vibration: def("react-native/Libraries/Vibration/Vibration")
};
function esmImportLine(local, target) {
  const path = JSON.stringify(target.path);
  if (target.exportKind === "default") return `import ${local} from ${path};`;
  if (target.exportKind === "namespace") return `import * as ${local} from ${path};`;
  return target.exportKind === local ? `import { ${local} } from ${path};` : `import { ${target.exportKind} as ${local} } from ${path};`;
}
function esmReexportLine(exported, target) {
  const path = JSON.stringify(target.path);
  if (target.exportKind === "default") return `export { default as ${exported} } from ${path};`;
  if (target.exportKind === "namespace") return `export * as ${exported} from ${path};`;
  return target.exportKind === exported ? `export { ${exported} } from ${path};` : `export { ${target.exportKind} as ${exported} } from ${path};`;
}
function cjsRequireExpr(target) {
  const req = `require(${JSON.stringify(target.path)})`;
  if (target.exportKind === "namespace") return req;
  if (target.exportKind === "default") {
    return `((__m) => (__m && typeof __m === "object" && "default" in __m ? __m.default : __m))(${req})`;
  }
  return `${req}.${target.exportKind}`;
}
var validatedSymbolsByRoot = /* @__PURE__ */ new Map();
function subpathExistsInRn(rnRoot, spec) {
  const rel = spec.replace(/^react-native\//, "");
  const base = join15(rnRoot, rel);
  for (const suffix of [".js", ".android.js", ".ios.js", ".native.js", ".ts", ".tsx", "/index.js"]) {
    if (existsSync10(`${base}${suffix}`)) return true;
  }
  return existsSync10(base);
}
function getValidatedSymbolMap(projectRoot) {
  if (!projectRoot) return RN_SYMBOL_IMPORTS;
  const key = resolve11(projectRoot);
  const cached = validatedSymbolsByRoot.get(key);
  if (cached) return cached;
  let rnRoot;
  try {
    rnRoot = dirname12(createRequire7(join15(key, "package.json")).resolve("react-native/package.json"));
  } catch {
    validatedSymbolsByRoot.set(key, RN_SYMBOL_IMPORTS);
    return RN_SYMBOL_IMPORTS;
  }
  const filtered = {};
  for (const [symbol, target] of Object.entries(RN_SYMBOL_IMPORTS)) {
    if (subpathExistsInRn(rnRoot, target.path)) filtered[symbol] = target;
  }
  validatedSymbolsByRoot.set(key, filtered);
  return filtered;
}
function rewriteImportDecl(stmt, symbols) {
  const source = readStringLiteral(stmt.source);
  const specifiers = Array.isArray(stmt.specifiers) ? stmt.specifiers : [];
  if (source !== "react-native" || stmt.importKind === "type" || specifiers.length === 0) return null;
  if (stmt.start == null || stmt.end == null) return null;
  const lines = [];
  for (const spec of specifiers) {
    if (spec.type !== "ImportSpecifier") return null;
    if (spec.importKind === "type") continue;
    const importedName = readKeyName(spec.imported);
    const local = spec.local;
    if (!importedName || !local || typeof local.name !== "string") return null;
    const target = symbols[importedName];
    if (!target) return null;
    lines.push(esmImportLine(local.name, target));
  }
  if (lines.length === 0) return null;
  return { start: stmt.start, end: stmt.end, text: lines.join(" ") };
}
function rewriteExportDecl(stmt, symbols) {
  const source = readStringLiteral(stmt.source);
  const specifiers = Array.isArray(stmt.specifiers) ? stmt.specifiers : [];
  if (source !== "react-native" || stmt.exportKind === "type" || specifiers.length === 0) return null;
  if (stmt.start == null || stmt.end == null) return null;
  const lines = [];
  for (const spec of specifiers) {
    if (spec.type !== "ExportSpecifier") return null;
    if (spec.exportKind === "type") continue;
    const importedName = readKeyName(spec.local);
    const exportedName = readKeyName(spec.exported);
    if (!importedName || !exportedName) return null;
    const target = symbols[importedName];
    if (!target) return null;
    lines.push(esmReexportLine(exportedName, target));
  }
  if (lines.length === 0) return null;
  return { start: stmt.start, end: stmt.end, text: lines.join(" ") };
}
function rewriteCjsDestructure(stmt, symbols) {
  const declarations = Array.isArray(stmt.declarations) ? stmt.declarations : [];
  if (declarations.length !== 1 || stmt.start == null || stmt.end == null) return null;
  const decl = declarations[0];
  if (!decl) return null;
  const id = decl.id;
  const init = decl.init;
  if (!id || id.type !== "ObjectPattern" || !init || init.type !== "CallExpression") return null;
  const callee = init.callee;
  const args = Array.isArray(init.arguments) ? init.arguments : [];
  if (!callee || callee.type !== "Identifier" || callee.name !== "require" || args.length !== 1) return null;
  if (readStringLiteral(args[0]) !== "react-native") return null;
  const properties = Array.isArray(id.properties) ? id.properties : [];
  if (properties.length === 0) return null;
  const lines = [];
  for (const prop of properties) {
    if (!isObjectPropertyNode(prop) || prop.computed) return null;
    const keyName = readKeyName(prop.key);
    const value = prop.value;
    if (!keyName || !value || value.type !== "Identifier" || typeof value.name !== "string") return null;
    const target = symbols[keyName];
    if (!target) return null;
    lines.push(`${String(stmt.kind)} ${value.name} = ${cjsRequireExpr(target)};`);
  }
  return { start: stmt.start, end: stmt.end, text: lines.join(" ") };
}
function rewriteMemberRequire(expr, symbols) {
  const property = expr.property;
  const object = expr.object;
  if (expr.computed || !property || property.type !== "Identifier" || typeof property.name !== "string") return null;
  if (!object || object.type !== "CallExpression" || expr.start == null || expr.end == null) return null;
  const callee = object.callee;
  const args = Array.isArray(object.arguments) ? object.arguments : [];
  if (!callee || callee.type !== "Identifier" || callee.name !== "require" || args.length !== 1) return null;
  if (readStringLiteral(args[0]) !== "react-native") return null;
  const target = symbols[property.name];
  if (!target) return null;
  return { start: expr.start, end: expr.end, text: cjsRequireExpr(target) };
}
function reactNativeSymbolsKey(projectRoot) {
  return hashContent(JSON.stringify(getValidatedSymbolMap(projectRoot)));
}
function findReactNativeImports(code, id, projectRoot) {
  if (!code.includes("react-native")) return [];
  const parsed = parseAstSync(code, id, {
    sourceType: "unambiguous",
    allowReturnOutsideFunction: true,
    projectRoot
  });
  if (!parsed) return [];
  const symbols = getValidatedSymbolMap(projectRoot);
  const replacements = [];
  walkAst(parsed.program, (node) => {
    if (node.type === "ImportDeclaration") {
      const rep = rewriteImportDecl(node, symbols);
      if (rep) replacements.push(rep);
    } else if (node.type === "ExportNamedDeclaration") {
      const rep = rewriteExportDecl(node, symbols);
      if (rep) replacements.push(rep);
    } else if (node.type === "VariableDeclaration") {
      const rep = rewriteCjsDestructure(node, symbols);
      if (rep) replacements.push(rep);
    } else if (node.type === "MemberExpression") {
      const rep = rewriteMemberRequire(node, symbols);
      if (rep) replacements.push(rep);
    }
  });
  return replacements;
}

// src/core/transform.ts
var selfRequire = createRequire8(import.meta.url);
var FLOW_CODE_RE = /@flow\b|\b(?:import|export)\s+type\b|\bopaque\s+type\b|\bexport\s+(?:interface|enum)\s+[A-Z]\w*\b|\bcomponent\s+[A-Z]\w*\s*\(|\(\s*[A-Za-z_$][\w$]*\s*\??\s*:\s*[A-Za-z_$?{[]/;
var FLOW_LINE_DECL_RE = /^[ \t]*(?:(?:import|export)\s+type\b|(?:export\s+)?opaque\s+type\b|export\s+(?:interface|enum)\s+[A-Z]\w*\b|(?:export\s+(?:default\s+)?)?component\s+[A-Z]\w*\s*\()/m;
var FLOW_PARAM_ANN_RE = /\(\s*[A-Za-z_$][\w$]*\s*\??\s*:\s*[A-Za-z_$?{[]/;
var EXPORT_DEFAULT_FROM_RE = /^([ \t]*export\s+)([\w$]+)\s*(?:,\s*\{([^}]*)\}\s*)?(?=\bfrom\s*['"])/gm;
var TYPESCRIPT_FILE_RE = /\.[cm]?tsx?$/;
var CLASS_BODY_RE = /\bclass\b[^;]*?\{/;
var CODEGEN_CALL_RE = /\bcodegenNativeComponent\s*(?:<[\s\S]{0,120}?>)?\s*\(/;
var ASYNC_GENERATOR_RE = /\basync\s+function\s*\*|\bfor\s+await\b|\basync\s*\*\s*[A-Za-z0-9_$[]/;
var STATIC_BLOCK_RE = /\bstatic\s*\{/;
var HERMES_COMPAT_PREFILTER_RE = /\basync\s+function\s*\*|\bfor\s+await\b|\basync\s*\*\s*[A-Za-z0-9_$[]|\bstatic\s*\{|\b(?:for|while|do)\b/;
function isFlowFile(id, code, projectRoot) {
  const normalized = id.replaceAll("\\", "/");
  if (!/\.[cm]?jsx?$/.test(normalized)) return false;
  if (/@flow\b/.test(code.slice(0, 2048))) return true;
  if (normalized.includes("/node_modules/react-native/") || normalized.includes("/node_modules/@react-native/")) {
    return /\b(?:import|export)\s+type\b|\bopaque\s+type\b|\bcomponent\s+[A-Z]\w*\s*\(/.test(code);
  }
  if (FLOW_LINE_DECL_RE.test(code)) return true;
  if (FLOW_PARAM_ANN_RE.test(code)) {
    const oxc = loadOxc(projectRoot);
    if (oxc) {
      try {
        return oxc.parseSync(id, code, { lang: "jsx", sourceType: "unambiguous" }).errors.length > 0;
      } catch {
        return true;
      }
    }
  }
  return false;
}
function flowParserOptions(code, { babelPreset }) {
  const takesRef = babelPreset === "expo" && code.includes("@flow");
  return { plugins: ["jsx", "flow"], ...takesRef ? { reactRuntimeTarget: "19" } : {} };
}
function resolveFlowPlugins(tryResolve) {
  const plugins = [];
  const flowParser = tryResolve("flow-parser/babel-plugin") ?? tryResolve("babel-plugin-syntax-hermes-parser");
  if (flowParser) plugins.push([flowParser, { parseLangTypes: "flow" }]);
  const flowEnums = tryResolve("babel-plugin-transform-flow-enums");
  if (flowEnums) plugins.push(flowEnums);
  plugins.push(
    tryResolve("@babel/plugin-transform-flow-strip-types") ?? selfRequire.resolve("@babel/plugin-transform-flow-strip-types")
  );
  return plugins;
}
function createNativeTransformPlugins(options) {
  const flowCacheDir = join16(options.cacheDir, "flow");
  const codegenCacheDir = join16(options.cacheDir, "codegen");
  const hermesCompatCacheDir = join16(options.cacheDir, "hermes-compat");
  const stats = {
    flowFiles: 0,
    flowCacheHits: 0,
    rnImportRewrites: 0,
    asyncGenFiles: 0,
    blockScopingFiles: 0,
    blockScopingCacheHits: 0,
    staticBlockFiles: 0
  };
  const strippedOutputById = /* @__PURE__ */ new Map();
  const isAlreadyStripped = (id, code) => strippedOutputById.get(id) === code;
  const markStripped = (id, code) => {
    strippedOutputById.set(id, code);
  };
  const tryResolveBabelPlugin = createBabelPluginResolver(options.root);
  const flowPlugins = resolveFlowPlugins(tryResolveBabelPlugin);
  const resolveBabelPlugin = (name) => {
    const found = tryResolveBabelPlugin(name);
    if (!found) throw new Error(`vite-native: required Babel plugin ${name} not found`);
    return found;
  };
  const asyncGenPlugin = resolveBabelPlugin("@babel/plugin-transform-async-generator-functions");
  const blockScopingPlugin = resolveBabelPlugin("@babel/plugin-transform-block-scoping");
  const classStaticBlockPlugin = tryResolveBabelPlugin("@babel/plugin-transform-class-static-block");
  const rnCodegenPlugin = tryResolveBabelPlugin("@react-native/babel-plugin-codegen");
  const tsBabelPlugin = tryResolveBabelPlugin("@babel/plugin-transform-typescript");
  const stripTsIfNeeded = (id, code) => {
    if (!/\.tsx?$/.test(id) || isAlreadyStripped(id, code)) return { code };
    const stripped = stripTypeScriptFast(id, code, options.root);
    markStripped(id, stripped.code);
    return stripped;
  };
  const codegenPlugin = rnCodegenPlugin ? {
    name: "vite-native:transform-codegen",
    enforce: "pre",
    transform: {
      filter: {
        id: { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/, /codegenNativeComponent\./] },
        code: { include: /\bcodegenNativeComponent\b/ }
      },
      async handler(rawCode, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        if (!CODEGEN_CALL_RE.test(rawCode)) return null;
        const isTs = /\.tsx?$/.test(id);
        const key = sha256Short("codegen-v3", options.babelPreset, rnCodegenPlugin, id, rawCode);
        const hit = readDiskCache(codegenCacheDir, key, options.resetCache);
        if (hit) {
          markStripped(id, hit.code);
          return toTransformResult(hit.code, hit.map, "jsx");
        }
        const plugins2 = isTs ? [
          rnCodegenPlugin,
          ...tsBabelPlugin ? [[tsBabelPlugin, { isTSX: id.endsWith(".tsx"), allowNamespaces: true }]] : []
        ] : [rnCodegenPlugin, ...flowPlugins];
        const result = await transformWithBabel(options, rawCode, {
          filename: id,
          babelrc: false,
          configFile: false,
          sourceMaps: true,
          parserOpts: isTs ? { plugins: ["typescript", "jsx"] } : flowParserOptions(rawCode, options),
          plugins: plugins2
        });
        if (result?.code == null) throw new Error(`vite-native: RN codegen returned null output for ${id}`);
        const entry = { code: result.code, map: result.map ?? null };
        writeDiskCache(codegenCacheDir, key, entry);
        markStripped(id, entry.code);
        return toTransformResult(entry.code, entry.map, "jsx");
      }
    }
  } : null;
  const flowPlugin = {
    name: "vite-native:transform-flow",
    enforce: "pre",
    transform: {
      filter: {
        id: { include: /\.[cm]?jsx?$/, exclude: [/^\0/] },
        code: { include: FLOW_CODE_RE }
      },
      async handler(rawCode, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        if (!isFlowFile(id, rawCode, options.root)) return null;
        stats.flowFiles++;
        const key = sha256Short("flow-v2", options.babelPreset, id, rawCode);
        const hit = readDiskCache(flowCacheDir, key, options.resetCache);
        if (hit) {
          stats.flowCacheHits++;
          return toTransformResult(hit.code, hit.map, "jsx");
        }
        const result = await transformWithBabel(options, rawCode, {
          filename: id,
          babelrc: false,
          configFile: false,
          sourceMaps: true,
          parserOpts: flowParserOptions(rawCode, options),
          plugins: flowPlugins
        });
        if (result?.code == null) throw new Error(`vite-native: Flow stripping returned null output for ${id}`);
        const entry = { code: result.code, map: result.map ?? null };
        writeDiskCache(flowCacheDir, key, entry);
        return toTransformResult(entry.code, entry.map, "jsx");
      }
    }
  };
  const exportDefaultFromPlugin = {
    name: "vite-native:transform-export-default-from",
    enforce: "pre",
    transform: {
      filter: {
        id: { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/] },
        code: { include: new RegExp(EXPORT_DEFAULT_FROM_RE.source, "m") }
      },
      handler(rawCode, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        if (parseAstSync(rawCode, id, { sourceType: "unambiguous", projectRoot: options.root })) return null;
        const code = rawCode.replace(
          EXPORT_DEFAULT_FROM_RE,
          (_, start, name, others = "") => `${start}{ default as ${name}, ${others}} `
        );
        return { code, map: null };
      }
    }
  };
  const filesWithClasses = /* @__PURE__ */ new Set();
  const filesWithDecorators = /* @__PURE__ */ new Set();
  const classFieldsPlugin = {
    name: "vite-native:transform-class-fields",
    transform: {
      filter: {
        id: { include: /\.[cm]?[jt]sx?(?:\?|$)/, exclude: [/^\0/] },
        code: { include: CLASS_BODY_RE }
      },
      handler(rawCode, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        const { hasClass, hasDecorators, edits } = cachedAnalysis(
          options,
          "class-fields",
          rawCode,
          id,
          () => analyzeClassFields(rawCode, id, options.root)
        );
        const code = edits.length > 0 ? applyReplacements(rawCode, edits) : rawCode;
        if (hasClass) filesWithClasses.add(id);
        if (hasDecorators && options.babelPreset === "expo") filesWithDecorators.add(id);
        return edits.length > 0 ? { code, map: null } : null;
      }
    }
  };
  const classesPlugin = {
    name: "vite-native:transform-classes",
    transform: {
      filter: { id: { include: /\.[cm]?[jt]sx?(?:\?|$)/, exclude: [/^\0/] }, code: { include: CLASS_BODY_RE } },
      async handler(rawCode, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        if (!filesWithClasses.has(id)) return null;
        const isTs = TYPESCRIPT_FILE_RE.test(id) && !isAlreadyStripped(id, rawCode);
        if (!filesWithDecorators.has(id)) {
          if (!isTs) return null;
          const { code, map } = stripTypeScriptFast(id, rawCode, options.root);
          markStripped(id, code);
          return toTransformResult(code, map ?? null, "jsx");
        }
        const isTSX = id.endsWith("x");
        const result = await transformWithBabel(options, rawCode, {
          filename: id,
          babelrc: false,
          configFile: false,
          sourceMaps: true,
          parserOpts: { plugins: [...isTs ? ["typescript"] : [], ...isTs && !isTSX ? [] : ["jsx"]] },
          plugins: [
            ...isTs ? [[resolveBabelPlugin("@babel/plugin-transform-typescript"), { isTSX }]] : [],
            [resolveBabelPlugin("@babel/plugin-proposal-decorators"), { legacy: true }],
            ...["class-properties", "private-methods", "private-property-in-object"].map((name) => [
              resolveBabelPlugin(`@babel/plugin-transform-${name}`),
              { loose: true }
            ])
          ]
        });
        if (result?.code == null) throw new Error(`vite-native: compiling the decorators of ${id} returned nothing`);
        markStripped(id, result.code);
        return toTransformResult(result.code, result.map ?? null, "jsx");
      }
    }
  };
  const adapterPlugins = options.adapter.transformPlugins?.(options) ?? [];
  const symbolsKey = options.treeShakeReactNativeImports ? reactNativeSymbolsKey(options.root) : "";
  const rnImportsPlugin = options.treeShakeReactNativeImports ? {
    name: "vite-native:transform-rn-imports",
    transform: {
      filter: {
        id: { exclude: [/^\0/, /\.json$/, /[\\/]node_modules[\\/]react-native[\\/]/] },
        code: { include: /['"]react-native['"]/ }
      },
      handler(rawCode, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        const edits = cachedAnalysis(
          options,
          `rn-imports-${symbolsKey}`,
          rawCode,
          id,
          () => findReactNativeImports(rawCode, id, options.root)
        );
        if (edits.length === 0) return null;
        stats.rnImportRewrites++;
        return { code: applyReplacements(rawCode, edits), map: null };
      }
    }
  } : null;
  const hermesCompatPlugin = {
    name: "vite-native:transform-hermes-compat",
    transform: {
      filter: {
        id: { exclude: [/^\0/, /\.json$/, /\.css$/] },
        code: { include: HERMES_COMPAT_PREFILTER_RE }
      },
      async handler(rawCode, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        const doAsyncGen = ASYNC_GENERATOR_RE.test(rawCode);
        const doStaticBlock = Boolean(classStaticBlockPlugin && STATIC_BLOCK_RE.test(rawCode));
        const doBlockScoping = cachedAnalysis(
          options,
          "loop-scoping",
          rawCode,
          id,
          () => needsLoopBlockScoping(rawCode, id, options.root)
        );
        if (!doAsyncGen && !doBlockScoping && !doStaticBlock) return null;
        const alreadyStripped = isAlreadyStripped(id, rawCode) ? "1" : "0";
        const mode = `${doAsyncGen ? "ag" : ""}${doBlockScoping ? "bs" : ""}${doStaticBlock ? "sb" : ""}`;
        const key = sha256Short("hermes-compat-v2", mode, alreadyStripped, id, rawCode);
        const hit = readDiskCache(hermesCompatCacheDir, key, options.resetCache);
        if (hit) {
          if (doAsyncGen) stats.asyncGenFiles++;
          if (doBlockScoping) {
            stats.blockScopingFiles++;
            stats.blockScopingCacheHits++;
          }
          if (doStaticBlock) stats.staticBlockFiles++;
          markStripped(id, hit.code);
          return toTransformResult(hit.code, hit.map);
        }
        if (doAsyncGen && !doBlockScoping && !doStaticBlock) {
          const oxcOut = lowerAsyncGeneratorsOxc(id, rawCode, options.root);
          if (oxcOut) {
            stats.asyncGenFiles++;
            markStripped(id, oxcOut.code);
            const entry2 = { code: oxcOut.code, map: oxcOut.map };
            writeDiskCache(hermesCompatCacheDir, key, entry2);
            return toTransformResult(entry2.code, entry2.map);
          }
        }
        const maps = [];
        const tsStep = stripTsIfNeeded(id, rawCode);
        if (tsStep.map) maps.push(tsStep.map);
        const code = tsStep.code;
        if (!code.trim()) return toTransformResult(code, composeMaps(maps));
        const runAsyncGen = ASYNC_GENERATOR_RE.test(code);
        const runBlockScoping = doBlockScoping && needsLoopBlockScoping(code, id, options.root);
        const runStaticBlock = Boolean(classStaticBlockPlugin && STATIC_BLOCK_RE.test(code));
        if (!runAsyncGen && !runBlockScoping && !runStaticBlock) {
          return maps.length > 0 ? toTransformResult(code, composeMaps(maps)) : null;
        }
        if (runAsyncGen) stats.asyncGenFiles++;
        if (runBlockScoping) stats.blockScopingFiles++;
        if (runStaticBlock) stats.staticBlockFiles++;
        const plugins2 = [];
        if (runAsyncGen) plugins2.push(asyncGenPlugin);
        if (runBlockScoping) plugins2.push(blockScopingPlugin);
        if (runStaticBlock && classStaticBlockPlugin) plugins2.push([classStaticBlockPlugin, { loose: true }]);
        const result = await transformWithBabel(options, code, {
          filename: id,
          babelrc: false,
          configFile: false,
          compact: true,
          sourceMaps: true,
          parserOpts: { plugins: ["jsx", "typescript"] },
          plugins: plugins2
        });
        if (result?.code == null) throw new Error(`vite-native: Hermes compat transform returned null for ${id}`);
        maps.push(result.map ?? null);
        const composed = composeMaps(maps);
        const entry = { code: result.code, map: composed };
        writeDiskCache(hermesCompatCacheDir, key, entry);
        markStripped(id, entry.code);
        return toTransformResult(entry.code, entry.map);
      }
    }
  };
  const asyncRestPlugin = {
    name: "vite-native:transform-async-rest",
    transform: {
      filter: {
        id: { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/] },
        code: { include: /\.\.\.\s*[[{]/ }
      },
      handler(rawCode, rawId) {
        if (!rawCode.includes("async")) return null;
        const id = rawId.split("?")[0] ?? rawId;
        const edits = cachedAnalysis(
          options,
          "async-rest",
          rawCode,
          id,
          () => findAsyncRestPatterns(rawCode, id, options.root)
        );
        return edits.length === 0 ? null : { code: applyReplacements(rawCode, edits), map: null };
      }
    }
  };
  const cssPlugin = {
    name: "vite-native:css-fallback",
    transform: {
      filter: {
        id: { include: /\.css$/, exclude: [/^\0/] }
      },
      handler(_code, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        if (options.css === "error") {
          throw new Error(`vite-native: unhandled CSS import in native bundle: ${id}`);
        }
        return toTransformResult("export default {};\n", null, "js");
      }
    }
  };
  const plugins = [
    ...codegenPlugin ? [codegenPlugin] : [],
    flowPlugin,
    exportDefaultFromPlugin,
    classFieldsPlugin,
    ...adapterPlugins,
    classesPlugin,
    ...rnImportsPlugin ? [rnImportsPlugin] : [],
    hermesCompatPlugin,
    asyncRestPlugin,
    cssPlugin
  ];
  return { plugins, stats };
}

// src/core/hermes.ts
function findHermesc(projectRoot) {
  const appReq = createRequire9(join17(resolve12(projectRoot), "package.json"));
  let compilerRoot;
  try {
    const rnPkg = appReq.resolve("react-native/package.json");
    compilerRoot = dirname13(createRequire9(rnPkg).resolve("hermes-compiler/package.json"));
  } catch {
  }
  if (!compilerRoot) {
    try {
      compilerRoot = dirname13(appReq.resolve("hermes-compiler/package.json"));
    } catch {
    }
  }
  if (!compilerRoot) {
    compilerRoot = dirname13(createRequire9(import.meta.url).resolve("hermes-compiler/package.json"));
  }
  const hostDir = process.platform === "darwin" ? "osx-bin" : process.platform === "win32" ? "win64-bin" : "linux64-bin";
  const binName = process.platform === "win32" ? "hermesc.exe" : "hermesc";
  const candidate = join17(compilerRoot, "hermesc", hostDir, binName);
  if (!existsSync11(candidate)) {
    throw new Error(`vite-native: hermesc binary not found at ${candidate}`);
  }
  return candidate;
}
var DEBUG_ID_PLACEHOLDER = "00000000-0000-4000-8000-000000000000";
function hasSentryInstalled(projectRoot) {
  try {
    createRequire9(join17(resolve12(projectRoot), "package.json")).resolve("@sentry/react-native/package.json");
    return true;
  } catch {
    return false;
  }
}
function deterministicDebugId(code) {
  const hex = createHash4("sha256").update(code).digest("hex");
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
  if (existsSync11(emittedMapPath)) {
    if (params.jsMapJson) {
      const hbcMap = JSON.parse(readFileSync10(emittedMapPath, "utf8"));
      const jsMap = JSON.parse(params.jsMapJson);
      const composed = remapping([hbcMap, jsMap], () => null);
      writeFileSync4(
        params.hbcMapPath,
        params.debugId ? JSON.stringify({ ...composed, debugId: params.debugId }) : JSON.stringify(composed)
      );
    } else {
      const raw = readFileSync10(emittedMapPath, "utf8");
      const out = params.debugId ? attachDebugIdToMapJson(raw, params.debugId) : raw;
      if (emittedMapPath !== params.hbcMapPath || params.debugId) {
        writeFileSync4(params.hbcMapPath, out);
      }
    }
  }
  return { hermescMs, hbcBytes: statSync5(params.hbcPath).size };
}
async function loadRolldown(projectRoot) {
  const tryLoadFrom = async (anchor) => {
    try {
      const req = createRequire9(anchor);
      const entry = req.resolve("rolldown");
      const mod = await import(pathToFileURL3(entry).href);
      return mod.rolldown;
    } catch {
      return void 0;
    }
  };
  const projectPkg = join17(projectRoot, "package.json");
  const fromProject = await tryLoadFrom(projectPkg);
  if (fromProject) return fromProject;
  try {
    const vitePkg = createRequire9(projectPkg).resolve("vite/package.json");
    const fromVite = await tryLoadFrom(vitePkg);
    if (fromVite) return fromVite;
  } catch {
  }
  try {
    const selfVitePkg = createRequire9(import.meta.url).resolve("vite/package.json");
    const fromSelfVite = await tryLoadFrom(selfVitePkg);
    if (fromSelfVite) return fromSelfVite;
  } catch {
  }
  const fromSelf = await tryLoadFrom(import.meta.url);
  if (fromSelf) return fromSelf;
  throw new Error("vite-native: could not resolve `rolldown` (expected via Vite 8)");
}
function minifyBundle(code, map, projectRoot) {
  const oxc = loadOxc(projectRoot);
  if (!oxc) throw new Error("vite-native: could not load Rolldown's minifier");
  const result = oxc.minifySync("index.js", code, {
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
      const pkg = JSON.parse(readFileSync10(join17(root, "package.json"), "utf8"));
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
  const rootDir = resolve12(input.root ?? process.cwd());
  const userConfig = await readUserConfig(input.loadViteConfig, rootDir, input.dev ? "serve" : "build");
  const options = resolveNativeOptions(mergeUserViteConfig({ ...input, root: rootDir }, userConfig));
  const outDir = resolve12(input.outDir ?? join17(options.root, ".vite-native/dist", options.platform));
  mkdirSync4(outDir, { recursive: true });
  const useBytecode = input.bytecode ?? !options.dev;
  const defaultBundleName = options.platform === "ios" ? "main.jsbundle" : useBytecode ? "index.hbc" : "index.android.bundle";
  const bundlePath = resolve12(input.bundleOutput ?? join17(outDir, defaultBundleName));
  const sourcemapPath = resolve12(input.sourcemapOutput ?? `${bundlePath}.map`);
  const assetsDir = resolve12(input.assetsDest ?? join17(outDir, "assets"));
  mkdirSync4(dirname13(bundlePath), { recursive: true });
  mkdirSync4(dirname13(sourcemapPath), { recursive: true });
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
            const marker = id.startsWith("\0") ? id.replaceAll("\0", "\\0") : relative6(options.root, id).replaceAll("\\", "/");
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
    id: id.startsWith("\0") ? id : relative6(options.root, id),
    renderedLength: mod.renderedLength
  })).sort((a, b) => b.renderedLength - a.renderedLength);
  let hermescMs = 0;
  let hbcBytes = jsBytes;
  if (useBytecode) {
    const jsPath = `${bundlePath}.js`;
    writeFileSync4(jsPath, finalJsCode, "utf8");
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
    if (!input.keepJs && existsSync11(jsPath)) rmSync3(jsPath, { force: true });
  } else {
    writeFileSync4(bundlePath, finalJsCode, "utf8");
    if (jsMapJson) writeFileSync4(sourcemapPath, jsMapJson, "utf8");
  }
  const discoveredAssets = [...resolveCtx.assets.values()];
  const writtenAssets = writeReleaseAssets(discoveredAssets, assetsDir, options.platform, {
    assetCatalogDest: input.assetCatalogDest
  });
  const bundleHash = createHash4("sha256").update(readFileSync10(bundlePath)).digest("hex");
  const manifestPath = join17(outDir, "manifest.json");
  const manifest = {
    bundler: "vite-native-rolldown",
    platform: options.platform,
    dev: options.dev,
    bytecode: useBytecode,
    bundle: relative6(outDir, bundlePath),
    bundleSha256: bundleHash,
    sourcemap: relative6(outDir, sourcemapPath),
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
  writeFileSync4(manifestPath, `${JSON.stringify(manifest, null, 2)}
`);
  let reportPath;
  if (input.report) {
    reportPath = join17(outDir, "report.json");
    writeFileSync4(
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
  discoverAsset,
  filterPlatformAssetScales,
  createAndroidKeepXml,
  createExpoUpdatesEmbeddedManifest,
  hashContent,
  DevModuleDiskCache,
  parseAstSync,
  walkAst,
  readStringLiteral,
  platformExtensions,
  readModuleSyntax,
  METRO_EXPORTS_RUNTIME,
  applyMetroExports,
  toTransformResult,
  resolveAppEntry,
  resolveMainModuleName,
  reactNativeAdapter,
  validatePort,
  isWebOnlyPlugin,
  isUserNativePlugin,
  expectsJavaScript,
  toJavaScript,
  withViteSafeErrorCapture,
  loadVite,
  mergeUserViteConfig,
  buildNativeDefines,
  isWebOnlyNativeAlias,
  readUserConfig,
  readReactNativeVersion,
  resolveNativeOptions,
  VIRTUAL_ENTRY,
  VIRTUAL_EMPTY,
  VIRTUAL_ASSET_PREFIX,
  stripScriptQuery,
  createNativeResolvePlugin,
  createNativeTransformPlugins,
  findHermesc,
  compileToHermesBytecode,
  buildNativeBundle
};
