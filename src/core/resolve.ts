import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Plugin } from "vite";
import { toLoadResult } from "../types/rolldown.ts";
import type { NativePlatform, ResolvedNativeOptions } from "./adapter.ts";
import {
  assetModuleSource,
  createAssetExtensionSet,
  type DiscoveredAsset,
  discoverAsset,
  isAssetPath,
} from "./assets.ts";
import { packageRoot } from "./package-root.ts";
import { SharedResolutions } from "./shared-resolutions.ts";

export const VIRTUAL_ENTRY = "\0vite-native:entry";
export const VIRTUAL_EMPTY = "\0vite-native:empty";
const VIRTUAL_STUB_PREFIX = "\0vite-native:stub:";
export const VIRTUAL_ASSET_PREFIX = "\0vite-native:asset:";
const VIRTUAL_RAW_PREFIX = "\0vite-native:raw:";

export const realOr = (path: string): string => {
  try {
    return typeof realpathSync.native === "function" ? realpathSync.native(path) : realpathSync(path);
  } catch {
    return path;
  }
};

export const isInPackage = (moduleName: string, name: string): boolean =>
  moduleName === name || moduleName.startsWith(`${name}/`);

export function platformExtensions(platform: NativePlatform, extra: readonly string[] = []): readonly string[] {
  const base = [".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs", ".cjs", ...extra];
  return [...base.map((ext) => `.${platform}${ext}`), ...base.map((ext) => `.native${ext}`), ...base, ".json"];
}

export function esmStubSource(name: string, message?: string): string {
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

const isFile = (p: string): boolean => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

type DirEntryKind = "file" | "link" | "other";
type DirCache = Map<string, Map<string, DirEntryKind> | null>;

function isFileExactCase(filePath: string, dirCache?: DirCache): boolean {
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

function platformSpecificExtensions(platform: NativePlatform, extra: readonly string[] = []): string[] {
  const platPrefix = `.${platform}.`;
  return platformExtensions(platform, extra).filter((ext) => ext.startsWith(platPrefix) || ext.startsWith(".native."));
}

export function resolveWithPlatformExtensions(
  basePath: string,
  platform: NativePlatform,
  importer?: string,
  dirCache?: DirCache,
  realPathOf: (p: string) => string = realOr,
  extraExts: readonly string[] = [],
): string | undefined {
  const exts = platformExtensions(platform, extraExts);
  const platExts = platformSpecificExtensions(platform, extraExts);
  const importerReal = importer ? realPathOf(importer) : "";
  const isOk = (candidate: string) =>
    isFileExactCase(candidate, dirCache) && (!importerReal || importerReal !== realPathOf(candidate));
  const ext = extname(basePath);
  const stem = ext ? basePath.slice(0, -ext.length) : basePath;

  if (ext !== "") {
    if (!stem.endsWith(`.${platform}`) && !stem.endsWith(".native")) {
      const exactPlat = `${stem}.${platform}${ext}`;
      if (isOk(exactPlat)) return exactPlat;
      for (const pExt of platExts) {
        if (!pExt.startsWith(`.${platform}.`)) continue;
        if (isOk(stem + pExt)) return stem + pExt;
      }
      const exactNative = `${stem}.native${ext}`;
      if (isOk(exactNative)) return exactNative;
      for (const pExt of platExts) {
        if (!pExt.startsWith(".native.")) continue;
        if (isOk(stem + pExt)) return stem + pExt;
      }
    }
    if (isOk(basePath)) return basePath;
    if (ext === ".js" || ext === ".mjs" || ext === ".cjs") {
      for (const gExt of [".ts", ".tsx", ".mts", ".cts", ".jsx"]) {
        if (isOk(stem + gExt)) return stem + gExt;
      }
    }
  }

  for (const candExt of exts) {
    if (isOk(basePath + candExt)) return basePath + candExt;
  }
  for (const candExt of exts) {
    const indexCandidate = join(basePath, `index${candExt}`);
    if (isOk(indexCandidate)) return indexCandidate;
  }
  return undefined;
}

/** Keeps the query a plugin loads by (`logo.svg?react`), and drops it from scripts, JSON and CSS. */
export function stripScriptQuery(id: string): string {
  const [path = id, query] = id.split("?", 2);
  return !query || /^(?:v|t)=/.test(query) || /\.(?:[cm]?[jt]sx?|json|css)$/.test(path) ? path : id;
}

function upgradeToPlatformVariant(
  filePath: string,
  importer: string | undefined,
  platform: NativePlatform,
  assetExts: ReadonlySet<string>,
  dirCache?: DirCache,
  realPathOf: (p: string) => string = realOr,
  extraExts: readonly string[] = [],
): string {
  const ext = extname(filePath);
  const stem = ext ? filePath.slice(0, -ext.length) : filePath;
  if (!ext || isAssetPath(filePath, assetExts)) return filePath;
  if (stem.endsWith(`.${platform}`) || stem.endsWith(".native")) return filePath;
  const importerReal = importer ? realPathOf(importer) : "";
  const isDistinct = (candidate: string) =>
    isFileExactCase(candidate, dirCache) && importerReal !== realPathOf(candidate);

  const platExts = platformSpecificExtensions(platform, extraExts);
  const exactPlat = `${stem}.${platform}${ext}`;
  if (isDistinct(exactPlat)) return exactPlat;
  for (const pExt of platExts) {
    if (!pExt.startsWith(`.${platform}.`)) continue;
    if (isDistinct(stem + pExt)) return stem + pExt;
  }
  const exactNative = `${stem}.native${ext}`;
  if (isDistinct(exactNative)) return exactNative;
  for (const pExt of platExts) {
    if (!pExt.startsWith(".native.")) continue;
    if (isDistinct(stem + pExt)) return stem + pExt;
  }
  return filePath;
}

type PackageAliasEntry = { dir: string; map: Record<string, string | false> };

function lookupPackageAliasField(
  spec: string,
  importer: string | undefined,
  platform: NativePlatform,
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
        const pkg = JSON.parse(readFileSync(manifest, "utf8")) as {
          browser?: unknown;
          "react-native"?: unknown;
        };
        const merged: Record<string, string | false> = {};
        for (const field of [pkg.browser, pkg["react-native"]]) {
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
    const targetFile = resolveWithPlatformExtensions(resolve(pkgDir, mapped), platform);
    if (!targetFile || realOr(targetFile) === realOr(importer)) return undefined;
    return { kind: "file", path: targetFile };
  }
  return { kind: "specifier", specifier: mapped };
}

function resolvePackageWithPlatformVariants(
  specifier: string,
  importer: string | undefined,
  appPkgAnchor: string,
  platform: NativePlatform,
): string | undefined {
  const parts = specifier.split("/");
  const pkgName = specifier.startsWith("@") ? (parts.length >= 2 ? `${parts[0]}/${parts[1]}` : "") : (parts[0] ?? "");
  if (!pkgName) return undefined;
  const subpath = specifier.slice(pkgName.length).replace(/^\//, "");

  const resolvers: NodeRequire[] = [];
  if (importer && !importer.startsWith("\0")) {
    try {
      resolvers.push(createRequire(importer));
    } catch {
      /* skip */
    }
  }
  resolvers.push(createRequire(appPkgAnchor));

  let pkgJsonPath: string | undefined;
  for (const req of resolvers) {
    try {
      pkgJsonPath = req.resolve(`${pkgName}/package.json`);
      break;
    } catch {
      /* try next */
    }
  }
  if (!pkgJsonPath) return undefined;
  const pkgDir = dirname(pkgJsonPath);

  if (subpath) return resolveWithPlatformExtensions(join(pkgDir, subpath), platform);
  try {
    const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as {
      "react-native"?: unknown;
      module?: unknown;
      main?: unknown;
    };
    const entries = [pkg["react-native"], pkg.module, pkg.main, "index"].filter(
      (v): v is string => typeof v === "string" && v.length > 0,
    );
    for (const entry of entries) {
      const hit = resolveWithPlatformExtensions(join(pkgDir, entry), platform);
      if (hit) return hit;
    }
  } catch {
    /* unreadable */
  }
  return undefined;
}

export type NativeResolverContext = {
  readonly assets: Map<string, DiscoveredAsset>;
  readonly assetExtensions: ReadonlySet<string>;
  invalidateCaches(): void;
};

function applyFileAliasPrefix(spec: string, alias: Readonly<Record<string, string>>, root: string): string | undefined {
  for (const [find, replacement] of Object.entries(alias)) {
    if (!isAbsolute(replacement) && !replacement.startsWith(".")) continue;
    const base = isAbsolute(replacement) ? replacement : resolve(root, replacement);
    if (spec === find) return base;
    const prefix = find.endsWith("/") ? find : `${find}/`;
    if (spec.startsWith(prefix)) return join(base, spec.slice(prefix.length));
  }
  return undefined;
}

function applyPackageAlias(spec: string, alias: Readonly<Record<string, string>>): string | undefined {
  const bare = spec.startsWith("node:") ? spec.slice(5) : spec;
  for (const [find, replacement] of Object.entries(alias)) {
    if (isAbsolute(replacement) || replacement.startsWith(".")) continue;
    if (spec === find || bare === find) return replacement;
    const prefix = find.endsWith("/") ? find : `${find}/`;
    if (spec.startsWith(prefix)) return `${replacement}/${spec.slice(prefix.length)}`;
  }
  return undefined;
}

export function createNativeResolvePlugin(
  options: ResolvedNativeOptions,
  alias: Readonly<Record<string, string>> = {},
  /** Plugins from `vite.config` that also resolve imports, which may give each importer another answer. */
  otherResolvers: { before: boolean; after: boolean } = { before: false, after: false },
): {
  plugin: Plugin;
  context: NativeResolverContext;
} {
  const appPkgAnchor = join(options.root, "package.json");
  const requireFromApp = createRequire(appPkgAnchor);
  let reactNativeRoot: string | undefined;
  let requireFromRn: NodeRequire | undefined;
  try {
    reactNativeRoot = dirname(requireFromApp.resolve("react-native/package.json"));
    requireFromRn = createRequire(join(reactNativeRoot, "package.json"));
  } catch {
    /* resolved lazily if absent */
  }

  const assetExts = createAssetExtensionSet(options.assetExtensions);
  const extraExts = options.adapter.extensions?.(options.platform) ?? [];
  const hmrClientPath = options.adapter.hmrClientPath?.(options);
  const normalizedAppRoot = realOr(options.root).replaceAll("\\", "/");
  const normalizedPkgRoot = realOr(packageRoot).replaceAll("\\", "/");

  const withoutExt = (p: string) => p.replace(/\.[cm]?[jt]sx?$/, "");
  const stubbedFiles = new Map<string, string>();
  for (const file of options.stubbedFiles)
    stubbedFiles.set(withoutExt(resolve(file)), relative(options.root, withoutExt(resolve(file))));
  const stubbedDirs = options.stubbedDirectories.map((dir) => ({
    prefix: resolve(dir).replace(/[\\/]+$/, "") + sep,
    label: `${relative(options.root, resolve(dir))}/`,
  }));

  const assets = new Map<string, DiscoveredAsset>();
  const stubContents = new Map<string, string>();
  const pkgAliasCache = new Map<string, PackageAliasEntry | null>();
  const dirEntriesCache: DirCache = new Map();
  const realPathCache = new Map<string, string>();
  const cachedRealOr = (p: string): string => {
    let hit = realPathCache.get(p);
    if (hit === undefined) {
      hit = realOr(p);
      realPathCache.set(p, hit);
    }
    return hit;
  };

  const registerStub = (name: string, message?: string): string => {
    const id = `${VIRTUAL_STUB_PREFIX}${name}`;
    if (!stubContents.has(id)) stubContents.set(id, esmStubSource(name, message));
    return id;
  };

  const isSingleton = (spec: string): boolean =>
    options.singletons.some((pkg) => spec === pkg || spec.startsWith(`${pkg}/`));

  /** React Native's own client only works with Metro, and brings its error formatting into release builds. */
  const replacedHmrClient = (file: string): string | undefined => {
    if (!file.replaceAll("\\", "/").endsWith("react-native/Libraries/Utilities/HMRClient.js")) return undefined;
    if (hmrClientPath || options.dev) return hmrClientPath;
    const shim = join(dirname(file), "HMRClientProdShim.js");
    return isFile(shim) ? shim : undefined;
  };

  const context: NativeResolverContext = {
    assets,
    assetExtensions: assetExts,
    invalidateCaches() {
      dirEntriesCache.clear();
      realPathCache.clear();
      options.adapter.invalidateCaches?.();
    },
  };

  // A dev server runs long enough for files to appear and disappear.
  const shared = options.dev || otherResolvers.after ? undefined : new SharedResolutions();

  type ResolveIdHook = Extract<NonNullable<Plugin["resolveId"]>, (...args: never[]) => unknown>;
  type ResolveArgs = [...Parameters<ResolveIdHook>, request: { isRenamed: boolean }];

  const plugin: Plugin = {
    name: "vite-native:resolve",
    enforce: "pre",

    resolveId(source, importer, resolveOpts) {
      const request = { isRenamed: false };
      const resolveIt = () => resolveModule.call(this, source, importer, resolveOpts, request);
      if (!shared || !importer) return resolveIt();
      const { kind, attributes = {} } = resolveOpts as { kind?: string; attributes?: Record<string, string> };
      const isPlain = !resolveOpts.isEntry && !resolveOpts.custom && Object.keys(attributes).length === 0;
      const key = isPlain ? shared.key(source, importer, kind) : undefined;
      if (!key) return resolveIt();
      const answer = shared.get(key, importer);
      if (answer && !options.adapter.resolveId?.(source, importer, options)) return answer;
      return resolveIt().then((result) => {
        // An earlier plugin has only seen the original name.
        if (result && !(request.isRenamed && otherResolvers.before))
          shared.set(key, importer, result as { id: string });
        return result;
      });
    },

    load: {
      filter: { id: /^\0vite-native:/ },
      async handler(id) {
        if (id === VIRTUAL_EMPTY) return "export default {};\n";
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
          return toLoadResult(`export default ${JSON.stringify(readFileSync(filePath, "utf8"))};\n`, "js");
        }
        const adapterLoaded = await options.adapter.load?.(id, options);
        if (adapterLoaded !== undefined && adapterLoaded !== null) return adapterLoaded;
        return null;
      },
    },
  };

  async function resolveModule(
    this: ThisParameterType<ResolveIdHook>,
    ...[source, importer, resolveOpts, request]: ResolveArgs
  ): Promise<Awaited<ReturnType<ResolveIdHook>>> {
    if (source.startsWith("\0vite-native:")) return source;
    if (source === "virtual:vite-native/entry") return VIRTUAL_ENTRY;

    // Adapter-specific resolution hook (e.g. `require.context` virtual IDs or custom framework modules).
    const adapterHit = await options.adapter.resolveId?.(source, importer, options);
    if (adapterHit) return adapterHit;

    // Vite `?raw` query idiom (`import text from "./foo.txt?raw"`).
    const qIdx = source.indexOf("?");
    if (qIdx >= 0) {
      const params = new URLSearchParams(source.slice(qIdx + 1));
      if (params.has("raw")) {
        const bareSource = source.slice(0, qIdx);
        const candidate = isAbsolute(bareSource)
          ? bareSource
          : importer && !importer.startsWith("\0") && (bareSource.startsWith("./") || bareSource.startsWith("../"))
            ? resolve(dirname(importer), bareSource)
            : undefined;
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
    const pkgAlias = lookupPackageAliasField(moduleName, importer, options.platform, pkgAliasCache);
    if (pkgAlias?.kind === "empty") return VIRTUAL_EMPTY;
    if (pkgAlias?.kind === "file") return pkgAlias.path;
    if (pkgAlias?.kind === "specifier") moduleName = pkgAlias.specifier;
    request.isRenamed = moduleName !== source;

    // Stubbed packages & relative stubbed files.
    const stubbedPkg = options.stubbedPackages.find((name) => isInPackage(moduleName, name));
    if (stubbedPkg !== undefined) return registerStub(stubbedPkg);
    if (stubbedFiles.size > 0 && importer && (moduleName.startsWith("./") || moduleName.startsWith("../"))) {
      const key = withoutExt(resolve(dirname(importer), moduleName));
      const label = stubbedFiles.get(key);
      if (label !== undefined) return registerStub(label);
    }

    // Under dev mode, replace Metro HMRClient with vite-native's device HMR client.
    // Under production mode, stub Metro HMRClient to an empty module (matching Metro's `empty-module.js`).
    if (
      moduleName === "react-native/Libraries/Utilities/HMRClient" ||
      moduleName === "react-native/Libraries/Utilities/HMRClient.js" ||
      moduleName === "@expo/metro/metro-runtime/modules/HMRClient" ||
      moduleName === "metro-runtime/src/modules/HMRClient"
    ) {
      if (hmrClientPath) return hmrClientPath;
      if (
        !options.dev &&
        (moduleName === "@expo/metro/metro-runtime/modules/HMRClient" ||
          moduleName === "metro-runtime/src/modules/HMRClient")
      ) {
        return VIRTUAL_EMPTY;
      }
    }

    // `@react-native/js-polyfills/*` resolves from `react-native/package.json` so strict pnpm finds it.
    if (moduleName.startsWith("@react-native/js-polyfills/")) {
      if (requireFromRn) {
        try {
          return requireFromRn.resolve(moduleName);
        } catch {
          /* fall through */
        }
      }
      return requireFromApp.resolve(moduleName);
    }

    // Direct React Native root & deep paths (`react-native`, `react-native/Libraries/*`, `react-native/src/*`, `react-native/asset-registry`).
    if (reactNativeRoot) {
      if (moduleName === "react-native" && !("react-native" in alias)) {
        const hit = resolveWithPlatformExtensions(
          join(reactNativeRoot, "index"),
          options.platform,
          undefined,
          dirEntriesCache,
          cachedRealOr,
          extraExts,
        );
        if (hit) return hit;
      }
      if (moduleName === "react-native/asset-registry") {
        const hit = resolveWithPlatformExtensions(
          join(reactNativeRoot, "src/asset-registry"),
          options.platform,
          undefined,
          dirEntriesCache,
          cachedRealOr,
          extraExts,
        );
        if (hit) return hit;
        // Before 0.87, `Image` reads the registry of this separate package.
        return requireFromRn?.resolve("@react-native/assets-registry/registry");
      }
      if (moduleName.startsWith("react-native/Libraries/") || moduleName.startsWith("react-native/src/")) {
        const subpath = moduleName.slice("react-native/".length);
        const hit = resolveWithPlatformExtensions(
          join(reactNativeRoot, subpath),
          options.platform,
          undefined,
          dirEntriesCache,
          cachedRealOr,
          extraExts,
        );
        if (hit) {
          return replacedHmrClient(hit) ?? hit;
        }
      }
    }

    // Static assets (including `@2x`/`@3x`-only assets reached directly or via `resolve.alias`).
    if (isAssetPath(moduleName, assetExts)) {
      const candidatePath = isAbsolute(moduleName)
        ? moduleName
        : importer && !importer.startsWith("\0") && (moduleName.startsWith("./") || moduleName.startsWith("../"))
          ? resolve(dirname(importer), moduleName)
          : applyFileAliasPrefix(moduleName, alias, options.root);
      if (candidatePath) {
        const discovered = discoverAsset(candidatePath, options.root, options.platform);
        if (discovered) {
          assets.set(discovered.canonicalPath, discovered);
          return `${VIRTUAL_ASSET_PREFIX}${discovered.canonicalPath}`;
        }
      }
    }

    // Standard Vite / Rolldown resolution with singleton pinning for React / RN / Expo in monorepos.
    const isBare =
      !moduleName.startsWith(".") &&
      !isAbsolute(moduleName) &&
      !moduleName.startsWith("#") &&
      !moduleName.startsWith("$");
    let resolved: { id: string; external?: boolean | "absolute" | "relative" } | null = null;

    if (isBare) {
      const pinToApp =
        !importer ||
        importer.startsWith("\0") ||
        isSingleton(moduleName) ||
        (() => {
          const normImp = cachedRealOr(importer).replaceAll("\\", "/");
          const outsideApp =
            !normImp.startsWith(`${normalizedAppRoot}/`) || normImp.startsWith(`${normalizedPkgRoot}/`);
          const inNodeModules = normImp.includes("/node_modules/") && !normImp.startsWith(`${normalizedPkgRoot}/`);
          return outsideApp && !inNodeModules;
        })();
      if (pinToApp) {
        resolved = await this.resolve(moduleName, appPkgAnchor, { ...resolveOpts, skipSelf: true });
      }
    }
    if (!resolved) {
      resolved = await this.resolve(moduleName, importer, { ...resolveOpts, skipSelf: true });
    }
    if (!resolved) {
      const aliasedPath = applyFileAliasPrefix(moduleName, alias, options.root);
      if (aliasedPath) {
        const platHit = resolveWithPlatformExtensions(
          aliasedPath,
          options.platform,
          importer,
          dirEntriesCache,
          cachedRealOr,
          extraExts,
        );
        if (platHit) resolved = { id: platHit, external: false };
      } else if (moduleName.startsWith("./") || moduleName.startsWith("../") || isAbsolute(moduleName)) {
        const base = isAbsolute(moduleName)
          ? moduleName
          : importer && !importer.startsWith("\0")
            ? resolve(dirname(importer), moduleName)
            : undefined;
        const platHit = base
          ? resolveWithPlatformExtensions(base, options.platform, importer, dirEntriesCache, cachedRealOr, extraExts)
          : undefined;
        if (platHit) resolved = { id: platHit, external: false };
      } else if (isBare) {
        const pkgPlatHit = resolvePackageWithPlatformVariants(moduleName, importer, appPkgAnchor, options.platform);
        if (pkgPlatHit) resolved = { id: pkgPlatHit, external: false };
      }
    }

    // Vite `consumer: "server"` marks Node builtins external; resolve npm polyfills for Hermes instead.
    if ((!resolved || resolved.external) && isBare) {
      const bareName = moduleName.startsWith("node:") ? moduleName.slice(5) : moduleName;
      for (const candidate of [`${bareName}/`, bareName]) {
        for (const req of [
          ...(importer && !importer.startsWith("\0") ? [createRequire(importer)] : []),
          requireFromApp,
        ]) {
          try {
            const hit = req.resolve(candidate);
            if (isAbsolute(hit)) {
              resolved = { id: hit, external: false };
              break;
            }
          } catch {
            /* try next */
          }
        }
        if (resolved && !resolved.external) break;
      }
    }
    if (!resolved || resolved.external) return resolved;

    let cleanPath = resolved.id.split("?")[0] ?? resolved.id;
    if (cleanPath.startsWith("\0")) return resolved;
    if (stripScriptQuery(resolved.id) !== cleanPath && !isAssetPath(resolved.id, assetExts)) return resolved;

    if (!isFileExactCase(cleanPath, dirEntriesCache)) {
      const ext = extname(cleanPath);
      const stem = ext ? cleanPath.slice(0, -ext.length) : cleanPath;
      const exactHit = resolveWithPlatformExtensions(
        stem,
        options.platform,
        importer,
        dirEntriesCache,
        cachedRealOr,
        extraExts,
      );
      cleanPath = exactHit ?? cachedRealOr(cleanPath);
    }

    if (isAssetPath(cleanPath, assetExts)) {
      const discovered = discoverAsset(cleanPath, options.root, options.platform);
      if (discovered) {
        assets.set(discovered.canonicalPath, discovered);
        return `${VIRTUAL_ASSET_PREFIX}${discovered.canonicalPath}`;
      }
    }

    const finalPath = upgradeToPlatformVariant(
      cleanPath,
      importer,
      options.platform,
      assetExts,
      dirEntriesCache,
      cachedRealOr,
      extraExts,
    );

    const fileLabel = stubbedFiles.get(withoutExt(finalPath));
    if (fileLabel !== undefined) return registerStub(fileLabel);
    for (const dir of stubbedDirs) {
      if (finalPath.startsWith(dir.prefix)) return registerStub(dir.label);
    }

    const hmrClient = replacedHmrClient(finalPath);
    if (hmrClient) return hmrClient;

    return finalPath === resolved.id ? resolved : finalPath;
  }

  return { plugin, context };
}
