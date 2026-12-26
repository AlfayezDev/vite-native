import { readdirSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import type { ResolvedNativeOptions } from "./adapter.ts";

export const realOr = (path: string): string => {
  try {
    return typeof realpathSync.native === "function" ? realpathSync.native(path) : realpathSync(path);
  } catch {
    return path;
  }
};

/** Vite writes `C:/app/a.ts` on Windows, and Node `C:\\app\\a.ts`. */
export const slashed = (path: string): string => (sep === "\\" ? path.replaceAll("\\", "/") : path);

export const isFile = (p: string): boolean => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

/** Every extension in the order Metro tries them: all variants of `.ts`, then all of the next one. */
export function platformExtensions({
  platform,
  sourceExtensions,
  adapter,
}: Pick<ResolvedNativeOptions, "platform" | "sourceExtensions" | "adapter">): readonly string[] {
  const all = new Set([...sourceExtensions, ...(adapter.extensions?.(platform) ?? []), ".mjs", ".cjs", ".mts"]);
  return [...all].flatMap((ext) => [`.${platform}${ext}`, `.native${ext}`, ext]);
}

type DirEntryKind = "file" | "link" | "other";
export type DirCache = Map<string, Map<string, DirEntryKind> | null>;

export function isFileExactCase(filePath: string, dirCache?: DirCache): boolean {
  const dir = dirname(filePath);
  const name = basename(filePath);
  if (dirCache) {
    let entries = dirCache.get(dir);
    if (entries === undefined) {
      try {
        const map = new Map<string, DirEntryKind>();
        for (const dirent of readdirSync(dir, { withFileTypes: true })) {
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
    if (kind === undefined || kind === "other") return false;
    if (kind === "file") return true;
    return isFile(filePath);
  }
  if (!isFile(filePath)) return false;
  try {
    return readdirSync(dir).includes(name);
  } catch {
    return true;
  }
}

export function resolveWithPlatformExtensions(
  basePath: string,
  extensions: readonly string[],
  importer?: string,
  dirCache?: DirCache,
  realPathOf: (p: string) => string = realOr,
): string | undefined {
  const importerReal = importer ? realPathOf(importer) : "";
  const isOk = (candidate: string) =>
    isFileExactCase(candidate, dirCache) && (!importerReal || importerReal !== realPathOf(candidate));

  if (isOk(basePath)) return basePath;
  for (const ext of extensions) {
    if (isOk(basePath + ext)) return basePath + ext;
  }
  for (const ext of extensions) {
    const index = join(basePath, `index${ext}`);
    if (isOk(index)) return index;
  }
  // TypeScript's `./file.js` for `file.ts`.
  const stem = /^(.+)\.[cm]?js$/.exec(basePath)?.[1];
  return stem && [".ts", ".tsx", ".mts", ".cts", ".jsx"].map((ext) => stem + ext).find(isOk);
}
