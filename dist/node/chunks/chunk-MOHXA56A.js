// src/core/babel.ts
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import remapping from "@jridgewell/remapping";
var selfRequire = createRequire(import.meta.url);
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
  const file = join(dir, `${key}.json`);
  if (!existsSync(file)) return void 0;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return void 0;
  }
}
function writeDiskCache(dir, key, entry) {
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${key}.json`), JSON.stringify(entry));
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
  const anchors = [];
  const seen = /* @__PURE__ */ new Set();
  const addAnchor = (from, pkg) => {
    try {
      const target = from.resolve(pkg);
      if (seen.has(target)) return void 0;
      seen.add(target);
      const r = createRequire(target);
      anchors.push(r);
      return r;
    } catch {
      return void 0;
    }
  };
  const appReq = createRequire(join(projectRoot, "package.json"));
  anchors.push(appReq);
  addAnchor(appReq, "babel-preset-expo/package.json");
  const expoReq = addAnchor(appReq, "expo/package.json");
  if (expoReq) addAnchor(expoReq, "babel-preset-expo/package.json");
  const rnReq = addAnchor(appReq, "react-native/package.json");
  if (rnReq) addAnchor(rnReq, "@react-native/babel-preset/package.json");
  anchors.push(selfRequire);
  return (name) => {
    for (const req of anchors) {
      try {
        return req.resolve(name);
      } catch {
      }
    }
    return void 0;
  };
}
var babelCache = /* @__PURE__ */ new Map();
function loadBabelTransformSync(projectRoot) {
  const cached = babelCache.get(projectRoot);
  if (cached) return cached;
  const tryLoad = (anchor) => {
    try {
      const mod = createRequire(anchor)("@babel/core");
      return mod.transformSync;
    } catch {
      return void 0;
    }
  };
  const fn = tryLoad(join(projectRoot, "package.json")) ?? tryLoad(import.meta.url);
  if (!fn) throw new Error("vite-native: `@babel/core` is required for Flow/Codegen/Worklets/Hermes native transforms");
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
  babelEnvName,
  setDefaultNodeEnv,
  sha256Short,
  readDiskCache,
  writeDiskCache,
  composeMaps,
  createBabelPluginResolver,
  runBabelTransform
};
