import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { SourceMapInput } from "@jridgewell/remapping";
import remapping from "@jridgewell/remapping";

export type BabelTransformOptions = {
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
  const req = createRequire(join(projectRoot, "package.json"));
  return (name: string): string | undefined => {
    try {
      return req.resolve(name);
    } catch {
      try {
        return selfRequire.resolve(name);
      } catch {
        return undefined;
      }
    }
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
