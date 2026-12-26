import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import type { ResolvedNativeOptions } from "./adapter.ts";
import { isFile, platformExtensions, realOr, resolveWithPlatformExtensions, slashed } from "./files.ts";
import { loadOxc, type OxcResolver } from "./oxc.ts";

/** The main fields that may also hold a map from files to their replacements. */
export function aliasFields(options: ResolvedNativeOptions): string[][] {
  return options.resolve.mainFields.filter((field) => field !== "main" && field !== "module").map((field) => [field]);
}

export type PackageAliasEntry = { dir: string; map: Record<string, string | false> };

export function lookupPackageAliasField(
  spec: string,
  importer: string | undefined,
  extensions: readonly string[],
  mainFields: readonly string[],
  cache: Map<string, PackageAliasEntry | null>,
): { kind: "empty" } | { kind: "file"; path: string } | { kind: "specifier"; specifier: string } | undefined {
  if (!importer || importer.startsWith("\0")) return undefined;
  let dir = dirname(importer);
  let entry: PackageAliasEntry | null | undefined;
  const visited: string[] = [];
  for (let depth = 0; depth < 8; depth++) {
    if (cache.has(dir)) {
      entry = cache.get(dir);
      break;
    }
    visited.push(dir);
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      try {
        const pkg = JSON.parse(readFileSync(manifest, "utf8")) as Record<string, unknown>;
        const merged: Record<string, string | false> = {};
        for (const field of mainFields.map((name) => pkg[name]).reverse()) {
          if (field && typeof field === "object" && !Array.isArray(field)) {
            for (const [k, v] of Object.entries(field as Record<string, unknown>)) {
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
    const parent = dirname(dir);
    if (parent === dir) {
      entry = null;
      break;
    }
    dir = parent;
  }
  const resolvedEntry = entry ?? null;
  for (const d of visited) cache.set(d, resolvedEntry);
  if (!resolvedEntry) return undefined;

  const { dir: pkgDir, map } = resolvedEntry;
  let mapped: string | false | undefined;
  if (spec.startsWith("./") || spec.startsWith("../")) {
    const absTarget = resolve(dirname(importer), spec);
    const rel = relative(pkgDir, absTarget).replaceAll("\\", "/");
    if (!rel.startsWith("..")) {
      const normalized = `./${rel}`;
      const candidates = [normalized];
      if (!extname(normalized)) {
        candidates.push(`${normalized}.js`, `${normalized}.ts`, `${normalized}.cjs`, `${normalized}.mjs`);
      } else {
        candidates.push(normalized.slice(0, -extname(normalized).length));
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

  if (mapped === undefined) return undefined;
  if (mapped === false) return { kind: "empty" };
  if (mapped.startsWith("./") || mapped.startsWith("../")) {
    const targetFile = resolveWithPlatformExtensions(resolve(pkgDir, mapped), extensions);
    if (!targetFile || realOr(targetFile) === realOr(importer)) return undefined;
    return { kind: "file", path: targetFile };
  }
  return { kind: "specifier", specifier: mapped };
}

type Kind = "import" | "require";
type Manifest = Record<string, unknown>;
type Resolvers = Record<Kind, OxcResolver>;

function splitSpecifier(specifier: string): { name: string; subpath: string } {
  const [, name = "", subpath = ""] = /^((?:@[^/]+\/)?[^/]+)(?:\/(.*))?$/.exec(specifier) ?? [];
  return { name, subpath };
}

/**
 * Picks the file of a package that Metro does, where Vite and Rolldown pick another:
 * - Vite's dev server treats every `require` as an `import`, and ignores `react-native` maps in `package.json`.
 * - Metro looks for a plain file when `exports` do not have the path. Before 0.88, also when a `package.json` is closer
 *   to it, and then maps did not apply to a file that `exports` named.
 */
export class PackageResolver {
  private readonly resolvers: { ordinary: Resolvers; exact: Resolvers; withoutMaps: Resolvers };
  private readonly manifests = new Map<string, Manifest | null>();
  private readonly maps = new Map<string, PackageAliasEntry | null>();
  private readonly extensions: readonly string[];
  private readonly options: ResolvedNativeOptions;

  constructor(options: ResolvedNativeOptions) {
    this.options = options;
    this.extensions = platformExtensions(options);
    const { ResolverFactory: Resolver } = loadOxc(options.root);
    const create = (kind: Kind, fields: string[][]) =>
      new Resolver({
        extensions: [...this.extensions],
        mainFields: [...options.resolve.mainFields],
        aliasFields: fields,
        conditionNames: ["default", kind, ...options.resolve.conditions],
      });
    const both = (fields: string[][]) => ({ import: create("import", fields), require: create("require", fields) });
    const fields = aliasFields(options);
    const exact = both(fields);
    const vite = create(
      "import",
      fields.filter(([field]) => field === "browser"),
    );
    this.resolvers = { ordinary: options.dev ? { import: vite, require: vite } : exact, exact, withoutMaps: both([]) };
  }

  /** `answer` is only replaced when it is the ordinary one, and not that of a plugin or an alias. */
  correct<T extends { id: string }>(
    answer: T | null,
    specifier: string,
    importer: string,
    kind: Kind,
  ): T | { id: string } | null {
    const { ordinary, exact, withoutMaps } = this.resolvers;
    const directory = dirname(realOr(importer));
    const isAnswer = (path: string | undefined) => path !== undefined && slashed(path) === slashed(answer!.id);
    const isOrdinary = !answer || isAnswer(ordinary[kind].sync(directory, specifier).path);
    if (!isOrdinary) return answer;

    const found = specifier.startsWith("#") ? undefined : this.findPackage(specifier, directory);
    const hasExports = found?.manifest.exports != null;
    const { exportsFromPackageRoot } = this.options.resolve;
    let path: string | undefined;
    if (!hasExports || exportsFromPackageRoot) path = exact[kind].sync(directory, specifier).path;
    else if (!this.hasNestedManifest(found)) {
      path =
        (found.subpath && this.mapFile(`./${found.subpath}`, found.directory)) ||
        withoutMaps[kind].sync(directory, specifier).path;
    }
    path ??= found && this.findPlainFile(join(found.directory, found.subpath));
    return !path || (answer && isAnswer(path)) ? answer : { id: path };
  }

  /** What `resolve.extraNodeModules` has for a package that is not installed. */
  resolveExtra(specifier: string, kind: Kind): { id: string } | null {
    const { name, subpath } = splitSpecifier(specifier);
    const extra = this.options.resolve.extraNodeModules[name]?.replaceAll("\\", "/");
    if (!extra) return null;
    const installed = /^(.*)\/node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(extra);
    if (!installed && isAbsolute(extra)) {
      const file = this.findPlainFile(join(extra, subpath));
      return file ? { id: file } : null;
    }
    const [, parent, target] = installed ?? ["", this.options.root, extra];
    return this.correct(null, subpath ? `${target}/${subpath}` : target, join(parent, "package.json"), kind);
  }

  clear(): void {
    this.manifests.clear();
    this.maps.clear();
    for (const { import: a, require: b } of Object.values(this.resolvers)) {
      a.clearCache();
      b.clearCache();
    }
  }

  private readManifest(directory: string): Manifest | null {
    let manifest = this.manifests.get(directory);
    if (manifest === undefined) {
      const file = join(directory, "package.json");
      manifest = isFile(file) ? (JSON.parse(readFileSync(file, "utf8")) as Manifest) : null;
      this.manifests.set(directory, manifest);
    }
    return manifest;
  }

  private findPackage(specifier: string, from: string) {
    const { name, subpath } = splitSpecifier(specifier);
    if (!name) return undefined;
    for (const start of [from, this.options.root]) {
      for (let parent = start; ; parent = dirname(parent)) {
        const directory = join(parent, "node_modules", name);
        const manifest = this.readManifest(directory);
        if (manifest) return { directory: realOr(directory), manifest, subpath };
        if (parent === dirname(parent)) break;
      }
    }
    return undefined;
  }

  private hasNestedManifest({ directory, subpath }: { directory: string; subpath: string }): boolean {
    for (let nested = join(directory, subpath); nested !== directory; nested = dirname(nested)) {
      if (this.readManifest(nested)) return true;
    }
    return false;
  }

  private findPlainFile(target: string): string | undefined {
    const manifest = this.readManifest(target);
    const main =
      manifest &&
      this.options.resolve.mainFields.map((field) => manifest[field]).find((v) => v && typeof v === "string");
    const path = manifest ? join(target, (main as string | undefined) ?? "index") : target;
    const file = resolveWithPlatformExtensions(path, this.extensions);
    if (!file) return undefined;
    return this.mapFile(`./${basename(file)}`, dirname(file)) ?? file;
  }

  private mapFile(path: string, directory: string): string | undefined {
    const importer = join(directory, "package.json");
    const { mainFields } = this.options.resolve;
    const mapped = lookupPackageAliasField(path, importer, this.extensions, mainFields, this.maps);
    return mapped?.kind === "file" ? mapped.path : undefined;
  }
}
