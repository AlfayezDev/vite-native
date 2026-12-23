import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { SourceMapInput } from "@jridgewell/remapping";
import remapping from "@jridgewell/remapping";

export type BabelTransformOptions = {
  envName?: string;
  filename?: string;
  babelrc?: boolean;
  configFile?: boolean;
  compact?: boolean | "auto";
  sourceMaps?: boolean;
  parserOpts?: { plugins?: unknown[] };
  plugins?: unknown[];
};

export type BabelFileResult = {
  code?: string | null;
  map?: unknown;
};

const selfRequire = createRequire(import.meta.url);

/** As Metro does. Plugins leave debugging data in the output, such as local file paths, unless this is a release name. */
export const babelEnvName = (dev: boolean): string => (dev ? "development" : process.env.BABEL_ENV || "production");

/** As Vite and Expo do, for config files and plugins that read it. */
export function setDefaultNodeEnv(dev: boolean): void {
  process.env.NODE_ENV ||= dev ? "development" : "production";
}

export type CachedTransform = {
  code: string;
  map: SourceMapInput | null;
};

export function sha256Short(...parts: string[]): string {
  const h = createHash("sha256");
  for (const part of parts) {
    h.update(part);
    h.update("\0");
  }
  return h.digest("hex").slice(0, 32);
}

export function readDiskCache(dir: string, key: string, reset: boolean): CachedTransform | undefined {
  if (reset) return undefined;
  const file = join(dir, `${key}.json`);
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as CachedTransform;
  } catch {
    return undefined;
  }
}

export function writeDiskCache(dir: string, key: string, entry: CachedTransform): void {
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${key}.json`), JSON.stringify(entry));
  } catch {
    /* ignore read-only or full cache dirs */
  }
}

export function composeMaps(maps: readonly (SourceMapInput | null | undefined)[]): SourceMapInput | null {
  const present = maps.filter((m): m is SourceMapInput => m != null);
  if (present.length === 0) return null;
  if (present.length === 1) return present[0] ?? null;
  return remapping(present.slice().reverse(), () => null) as SourceMapInput;
}

export function createBabelPluginResolver(projectRoot: string): (name: string) => string | undefined {
  const anchors: NodeRequire[] = [];
  const seen = new Set<string>();
  const addAnchor = (from: NodeRequire, pkg: string): NodeRequire | undefined => {
    try {
      const target = from.resolve(pkg);
      if (seen.has(target)) return undefined;
      seen.add(target);
      const r = createRequire(target);
      anchors.push(r);
      return r;
    } catch {
      return undefined;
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

  return (name: string): string | undefined => {
    for (const req of anchors) {
      try {
        return req.resolve(name);
      } catch {
        /* try next anchor */
      }
    }
    return undefined;
  };
}

type BabelTransformSyncFn = (code: string, opts?: BabelTransformOptions) => BabelFileResult | null;
const babelCache = new Map<string, BabelTransformSyncFn>();

export function loadBabelTransformSync(projectRoot: string): BabelTransformSyncFn {
  const cached = babelCache.get(projectRoot);
  if (cached) return cached;
  const tryLoad = (anchor: string): BabelTransformSyncFn | undefined => {
    try {
      const mod = createRequire(anchor)("@babel/core") as { transformSync?: BabelTransformSyncFn };
      return mod.transformSync;
    } catch {
      return undefined;
    }
  };
  const fn = tryLoad(join(projectRoot, "package.json")) ?? tryLoad(import.meta.url);
  if (!fn) throw new Error("vite-native: `@babel/core` is required for Flow/Codegen/Worklets/Hermes native transforms");
  babelCache.set(projectRoot, fn);
  return fn;
}

export function runBabelTransform(
  projectRoot: string,
  code: string,
  opts: BabelTransformOptions,
): BabelFileResult | null {
  const transformSync = loadBabelTransformSync(projectRoot);
  const errCtor = Error as ErrorConstructor & { prepareStackTrace?: unknown };
  const prevPrepare = errCtor.prepareStackTrace;
  try {
    return transformSync(code, opts);
  } finally {
    if (errCtor.prepareStackTrace !== prevPrepare) {
      if (prevPrepare === undefined) Reflect.deleteProperty(errCtor, "prepareStackTrace");
      else errCtor.prepareStackTrace = prevPrepare;
    }
  }
}
