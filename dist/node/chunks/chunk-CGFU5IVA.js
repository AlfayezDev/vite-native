// src/core/installed.ts
import { createRequire } from "node:module";
import { join as join2, resolve as resolve2 } from "node:path";

// src/core/package-root.ts
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
function findPackageRoot(startDir) {
  let dir = startDir;
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, "package.json"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return startDir;
}
var here = typeof import.meta.dirname === "string" ? import.meta.dirname : dirname(fileURLToPath(import.meta.url));
var packageRoot = findPackageRoot(here);
function packageFile(relPath) {
  return resolve(packageRoot, relPath);
}

// src/core/installed.ts
var requireFrom = (root) => createRequire(join2(resolve2(root), "package.json"));
function resolveFromAny(requires, specifier) {
  for (const require2 of requires) {
    try {
      return require2.resolve(specifier);
    } catch {
    }
  }
  return void 0;
}
var resolveFromApp = (root, specifier) => resolveFromAny([requireFrom(root)], specifier);
var hasInstalledPackage = (root, name) => resolveFromApp(root, `${name}/package.json`) !== void 0;
function requiresAlong(root, chains) {
  const app = requireFrom(root);
  const found = /* @__PURE__ */ new Map();
  for (const chain of chains) {
    let from = app;
    for (const name of chain) {
      const manifest = resolveFromAny([from], `${name}/package.json`);
      if (!manifest) break;
      from = createRequire(manifest);
      if (!found.has(manifest)) found.set(manifest, from);
    }
  }
  return [app, ...found.values(), requireFrom(packageRoot)];
}
function resolveRolldown(specifier, projectRoot = packageRoot) {
  for (const root of [projectRoot, packageRoot]) {
    const vite = resolveFromApp(root, "vite/package.json");
    const rolldown = vite && resolveFromAny([createRequire(vite)], specifier);
    if (rolldown) return rolldown;
  }
  throw new Error("vite-native: could not find Rolldown, which comes with Vite 8");
}

// src/core/babel.ts
import { createHash } from "node:crypto";
import { existsSync as existsSync2, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire as createRequire2 } from "node:module";
import { join as join3 } from "node:path";
import remapping from "@jridgewell/remapping";
var babelEnvName = (dev) => dev ? "development" : process.env.BABEL_ENV || "production";
function setDefaultNodeEnv(dev) {
  process.env.NODE_ENV ||= dev ? "development" : "production";
}
function sha256Short(...parts) {
  const h = createHash("sha256");
  for (const part of parts) {
    h.update(part);
    h.update("\0");
  }
  return h.digest("hex").slice(0, 32);
}
function readDiskCache(dir, key, reset) {
  if (reset) return void 0;
  const file = join3(dir, `${key}.json`);
  if (!existsSync2(file)) return void 0;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return void 0;
  }
}
function writeDiskCache(dir, key, entry) {
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join3(dir, `${key}.json`), JSON.stringify(entry));
  } catch {
  }
}
function composeMaps(maps) {
  const present = maps.filter((m) => m != null);
  if (present.length === 0) return null;
  if (present.length === 1) return present[0] ?? null;
  return remapping(present.slice().reverse(), () => null);
}
function createBabelPluginResolver(projectRoot) {
  const requires = requiresAlong(projectRoot, [
    ["babel-preset-expo"],
    ["expo", "babel-preset-expo"],
    ["react-native", "@react-native/babel-preset"]
  ]);
  return (name) => resolveFromAny(requires, name);
}
var findBabelCore = (projectRoot) => resolveFromAny(requiresAlong(projectRoot, []), "@babel/core");
var babelCache = /* @__PURE__ */ new Map();
function loadBabelTransformSync(projectRoot) {
  const cached = babelCache.get(projectRoot);
  if (cached) return cached;
  const file = findBabelCore(projectRoot);
  if (!file) throw new Error("vite-native: `@babel/core` is not installed. Expo and React Native's template have it.");
  const { transformSync: fn } = createRequire2(file)(file);
  babelCache.set(projectRoot, fn);
  return fn;
}
function runBabelTransform(projectRoot, code, opts) {
  const transformSync = loadBabelTransformSync(projectRoot);
  const errCtor = Error;
  const prevPrepare = errCtor.prepareStackTrace;
  try {
    return transformSync(code, opts);
  } finally {
    if (errCtor.prepareStackTrace !== prevPrepare) {
      if (prevPrepare === void 0) Reflect.deleteProperty(errCtor, "prepareStackTrace");
      else errCtor.prepareStackTrace = prevPrepare;
    }
  }
}

export {
  packageRoot,
  packageFile,
  resolveFromAny,
  resolveFromApp,
  hasInstalledPackage,
  requiresAlong,
  resolveRolldown,
  babelEnvName,
  setDefaultNodeEnv,
  sha256Short,
  readDiskCache,
  writeDiskCache,
  composeMaps,
  createBabelPluginResolver,
  findBabelCore,
  runBabelTransform
};
