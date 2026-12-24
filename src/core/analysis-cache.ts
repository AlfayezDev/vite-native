import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deserialize, serialize } from "node:v8";
import type { ResolvedNativeOptions } from "./adapter.ts";
import { hashContent, isDevDiskCacheEnabled } from "./dev-cache.ts";
import { inferOxcLang } from "./oxc.ts";
import { packageFile } from "./package-root.ts";

/** Changes when vite-native does, so results of another version are never used. */
function toolVersion(): string {
  const { version } = JSON.parse(readFileSync(packageFile("package.json"), "utf8")) as { version: string };
  return `${version}:${statSync(fileURLToPath(import.meta.url)).mtimeMs}`;
}

/**
 * Remembers what release builds learn by parsing a file, for the next build. Results are stored by the file's content,
 * so an edited file is analyzed again.
 */
class AnalysisCache {
  private readonly file: string;
  private readonly version = toolVersion();
  private previous = new Map<string, unknown>();
  private readonly current = new Map<string, unknown>();
  private isDirty = false;

  constructor(cacheDir: string, platform: string, canRead: boolean) {
    this.file = join(cacheDir, `analysis-${platform}.v8`);
    if (!canRead) return;
    try {
      const saved = deserialize(readFileSync(this.file)) as { version?: string; results?: Map<string, unknown> };
      if (saved.version === this.version && saved.results instanceof Map) this.previous = saved.results;
    } catch {
      /* first build, or a damaged file */
    }
  }

  get<T>(key: string, analyze: () => T): T {
    if (this.current.has(key)) return this.current.get(key) as T;
    const isKnown = this.previous.has(key);
    const result = isKnown ? (this.previous.get(key) as T) : analyze();
    if (!isKnown) this.isDirty = true;
    this.current.set(key, result);
    return result;
  }

  /** Keeps only the results this build used. */
  save(): void {
    if (!this.isDirty && this.current.size === this.previous.size) return;
    try {
      mkdirSync(join(this.file, ".."), { recursive: true });
      const temporary = `${this.file}.${process.pid}.tmp`;
      writeFileSync(temporary, serialize({ version: this.version, results: this.current }));
      renameSync(temporary, this.file);
    } catch {
      /* read-only or full disk */
    }
  }
}

const caches = new WeakMap<ResolvedNativeOptions, AnalysisCache>();

/** `inputs` lists everything besides the code that `analyze` depends on. */
export function cachedAnalysis<T>(
  options: ResolvedNativeOptions,
  inputs: string,
  code: string,
  id: string,
  analyze: () => T,
): T {
  if (options.dev || !isDevDiskCacheEnabled()) return analyze();
  let cache = caches.get(options);
  if (!cache) {
    cache = new AnalysisCache(options.cacheDir, options.platform, !options.resetCache);
    caches.set(options, cache);
  }
  return cache.get(`${inputs}:${inferOxcLang(id)}:${hashContent(code)}`, analyze);
}

export function saveAnalysisCache(options: ResolvedNativeOptions): void {
  caches.get(options)?.save();
}
