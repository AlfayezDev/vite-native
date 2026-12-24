import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { deserialize, serialize } from "node:v8";
import type { SourceMapInput } from "@jridgewell/remapping";
import type { ResolvedNativeOptions } from "./adapter.ts";

const DEV_CACHE_SCHEMA_VERSION = "dev-cjs-v9";

const CONFIG_FILES = [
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
  "app.config.cjs",
] as const;

const LOCK_FILES = ["pnpm-lock.yaml", "bun.lock", "bun.lockb", "package-lock.json", "yarn.lock"] as const;

export type CachedDevModuleEntry = {
  mtimeMs: number;
  size: number;
  hash: string;
  code: string;
  lineCount: number;
  specs: string[];
  optionalSpecs: string[];
  /** The ones that only `require` loads. */
  requiredSpecs: string[];
  /** Non-virtual resolved targets for `node_modules` files (virtual/asset targets are always re-resolved). */
  resolvedDeps?: Record<string, string>;
};

type SerializedDevCache = {
  version: typeof DEV_CACHE_SCHEMA_VERSION;
  fingerprint: string;
  entries: Map<string, CachedDevModuleEntry>;
  dirMtimes: Map<string, number>;
};

type SerializedDevMaps = {
  version: typeof DEV_CACHE_SCHEMA_VERSION;
  fingerprint: string;
  maps: Map<string, SourceMapInput>;
};

export function hashContent(content: string): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 24);
}

export function computeDevCacheFingerprint(params: {
  options: ResolvedNativeOptions;
  define: Readonly<Record<string, string>>;
  alias: Readonly<Record<string, string>>;
  pluginNames: readonly string[];
  /** Local files imported by `vite.config`, such as a plugin of the app. */
  configFiles?: readonly string[];
}): string {
  const { options, define, alias, pluginNames, configFiles = [] } = params;
  const h = createHash("sha256");
  const runtimeTag = "bun" in process.versions ? `bun-${process.versions.bun}` : `node-${process.versions.v8}`;
  h.update(DEV_CACHE_SCHEMA_VERSION);
  h.update(runtimeTag);

  const workletsKey =
    typeof options.worklets === "object" && options.worklets !== null
      ? {
          enabled: options.worklets.enabled ?? null,
          all: options.worklets.all ?? null,
          include: options.worklets.include?.map((r) => r.toString()) ?? null,
        }
      : options.worklets;

  h.update(
    JSON.stringify({
      platform: options.platform,
      dev: options.dev,
      entryFile: options.entryFile ?? null,
      assetExtensions: options.assetExtensions,
      fastRefresh: options.fastRefresh,
      worklets: workletsKey,
      reactCompiler: options.reactCompiler,
      babel: options.babel
        ? {
            plugins: options.babel.plugins ?? null,
            include: options.babel.include?.map((r) => r.toString()) ?? null,
            exclude: options.babel.exclude?.map((r) => r.toString()) ?? null,
          }
        : null,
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
      plugins: pluginNames,
    }),
  );

  for (const rel of new Set([...CONFIG_FILES, ...configFiles])) {
    const abs = resolve(options.root, rel);
    if (!existsSync(abs)) continue;
    try {
      h.update(`\0cfg:${rel}:`);
      h.update(readFileSync(abs));
    } catch {
      /* unreadable config file */
    }
  }

  for (const rel of LOCK_FILES) {
    const abs = join(options.root, rel);
    if (!existsSync(abs)) continue;
    try {
      const st = statSync(abs);
      h.update(`\0lock:${rel}:${st.mtimeMs}:${st.size}`);
    } catch {
      /* ignore */
    }
  }

  return h.digest("hex").slice(0, 16);
}

export function isDevDiskCacheEnabled(): boolean {
  return process.env.VITE_NATIVE_NO_CACHE !== "1";
}

export class DevModuleDiskCache {
  readonly enabled: boolean;
  readonly cacheDir: string;
  readonly cachePath: string;
  readonly mapsPath: string;
  readonly fingerprint: string;
  private readonly platform: string;
  private entries = new Map<string, CachedDevModuleEntry>();
  private dirMtimes = new Map<string, number>();
  private readonly validDirs = new Set<string>();
  private maps = new Map<string, SourceMapInput>();
  private mapsLoaded = false;
  private dirty = false;
  private mapsDirty = false;
  private writeInFlight = false;
  private flushGen = 0;
  private pendingWrite: Promise<void> | null = null;
  private stats = { hits: 0, misses: 0 };

  constructor(params: {
    options: ResolvedNativeOptions;
    define: Readonly<Record<string, string>>;
    alias: Readonly<Record<string, string>>;
    pluginNames: readonly string[];
    configFiles?: readonly string[];
  }) {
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

  get hitCount(): number {
    return this.stats.hits;
  }

  get missCount(): number {
    return this.stats.misses;
  }

  private load(): void {
    if (!existsSync(this.cachePath)) {
      this.mapsLoaded = true;
      return;
    }
    try {
      const parsed = deserialize(readFileSync(this.cachePath)) as Partial<SerializedDevCache>;
      if (
        parsed.version === DEV_CACHE_SCHEMA_VERSION &&
        parsed.fingerprint === this.fingerprint &&
        parsed.entries instanceof Map
      ) {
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

  isDirUnchanged(dir: string): boolean {
    return this.validDirs.has(dir);
  }

  recordDir(dir: string): void {
    if (!this.enabled || this.dirMtimes.has(dir)) return;
    try {
      const mtime = statSync(dir).mtimeMs;
      this.dirMtimes.set(dir, mtime);
      this.validDirs.add(dir);
      this.dirty = true;
    } catch {
      /* ignore */
    }
  }

  invalidateDirs(): void {
    this.validDirs.clear();
    this.dirMtimes.clear();
    this.dirty = true;
  }

  private ensureMapsLoaded(): void {
    if (this.mapsLoaded) return;
    this.mapsLoaded = true;
    if (!existsSync(this.mapsPath)) return;
    try {
      const parsed = deserialize(readFileSync(this.mapsPath)) as Partial<SerializedDevMaps>;
      if (
        parsed.version === DEV_CACHE_SCHEMA_VERSION &&
        parsed.fingerprint === this.fingerprint &&
        parsed.maps instanceof Map
      ) {
        // Merge disk maps without overwriting newer in-memory entries updated during this session.
        for (const [id, map] of parsed.maps) {
          if (!this.maps.has(id)) this.maps.set(id, map);
        }
      }
    } catch {
      /* ignore corrupt map sidecar */
    }
  }

  /** Lazily loads source maps sidecar only when `/index.bundle.map` or `/symbolicate` needs them. */
  getRawMap(id: string): SourceMapInput | null {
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
  getByStat(id: string, mtimeMs: number, size: number): CachedDevModuleEntry | undefined {
    if (!this.enabled) return undefined;
    const entry = this.entries.get(id);
    if (entry && entry.mtimeMs === mtimeMs && entry.size === size) {
      this.stats.hits++;
      return entry;
    }
    return undefined;
  }

  /** Content-hash fallback when mtime drifted (e.g. git checkout) or a custom `load` hook ran. */
  getByHash(id: string, hash: string, mtimeMs: number, size: number): CachedDevModuleEntry | undefined {
    if (!this.enabled) return undefined;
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
    return undefined;
  }

  set(id: string, entry: CachedDevModuleEntry, rawMap: SourceMapInput | null): void {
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

  delete(id: string): void {
    if (this.entries.delete(id)) {
      this.dirty = true;
    }
    if (this.maps.delete(id)) {
      this.mapsDirty = true;
    }
  }

  private serializeEntries(): Buffer {
    const payload: SerializedDevCache = {
      version: DEV_CACHE_SCHEMA_VERSION,
      fingerprint: this.fingerprint,
      entries: this.entries,
      dirMtimes: this.dirMtimes,
    };
    return serialize(payload);
  }

  private serializeMaps(): Buffer {
    this.ensureMapsLoaded();
    const payload: SerializedDevMaps = {
      version: DEV_CACHE_SCHEMA_VERSION,
      fingerprint: this.fingerprint,
      maps: this.maps,
    };
    return serialize(payload);
  }

  private pruneStaleFiles(): void {
    try {
      const prefix = `dev-cjs-${this.platform}-`;
      const keepEntries = `dev-cjs-${this.platform}-${this.fingerprint}.v8`;
      const keepMaps = `dev-cjs-${this.platform}-${this.fingerprint}.maps.v8`;
      for (const name of readdirSync(this.cacheDir)) {
        if (
          name.startsWith(prefix) &&
          (name.endsWith(".v8") || name.endsWith(".json") || name.endsWith(".tmp")) &&
          name !== keepEntries &&
          name !== keepMaps
        ) {
          rmSync(join(this.cacheDir, name), { force: true });
        }
      }
    } catch {
      /* ignore prune errors */
    }
  }

  /** Non-blocking atomic persist after a bundle completes. */
  scheduleFlush(): void {
    if (!this.enabled || (!this.dirty && !this.mapsDirty)) return;
    const writeEntries = this.dirty;
    const writeMaps = this.mapsDirty;
    const gen = ++this.flushGen;
    this.dirty = false;
    this.mapsDirty = false;
    this.writeInFlight = true;
    const entriesBuf = writeEntries ? this.serializeEntries() : null;
    const mapsBuf = writeMaps ? this.serializeMaps() : null;
    const stamp = `${process.pid}.${gen}`;
    const run = async (): Promise<void> => {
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
        /* ignore write failures on read-only dirs */
      } finally {
        if (gen === this.flushGen) this.writeInFlight = false;
      }
    };
    const next = (this.pendingWrite ?? Promise.resolve()).then(run);
    this.pendingWrite = next;
  }

  /** Synchronous atomic persist used on server shutdown so no cache update is lost. */
  flushSync(): void {
    if (!this.enabled || (!this.dirty && !this.mapsDirty && !this.writeInFlight)) return;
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
      /* ignore write failures */
    }
  }
}
