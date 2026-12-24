import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Plugin } from "vite";
import { toLoadResult } from "../types/rolldown.ts";
import type { ResolvedNativeOptions } from "./adapter.ts";
import {
  assetModuleSource,
  createAssetExtensionSet,
  type DiscoveredAsset,
  discoverAsset,
  isAssetPath,
} from "./assets.ts";
import {
  type DirCache,
  isFile,
  isFileExactCase,
  platformExtensions,
  realOr,
  resolveWithPlatformExtensions,
} from "./files.ts";
import { packageRoot } from "./package-root.ts";
import { lookupPackageAliasField, type PackageAliasEntry, PackageResolver } from "./packages.ts";
import { SharedResolutions } from "./shared-resolutions.ts";

export const VIRTUAL_ENTRY = "\0vite-native:entry";
export const VIRTUAL_EMPTY = "\0vite-native:empty";
const VIRTUAL_STUB_PREFIX = "\0vite-native:stub:";
export const VIRTUAL_ASSET_PREFIX = "\0vite-native:asset:";
const VIRTUAL_RAW_PREFIX = "\0vite-native:raw:";

export const isInPackage = (moduleName: string, name: string): boolean =>
  moduleName === name || moduleName.startsWith(`${name}/`);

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

/** Keeps the query a plugin loads by (`logo.svg?react`), and drops it from scripts, JSON and CSS. */
export function stripScriptQuery(id: string): string {
  const [path = id, query] = id.split("?", 2);
  return !query || /^(?:v|t)=/.test(query) || /\.(?:[cm]?[jt]sx?|json|css)$/.test(path) ? path : id;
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
  const extensions = platformExtensions(options);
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

  const registerStub = (name: string): string => {
    const id = `${VIRTUAL_STUB_PREFIX}${name}`;
    if (!stubContents.has(id)) stubContents.set(id, esmStubSource(name, options.adapter.stubMessage?.(name, options)));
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

  const packages = new PackageResolver(options);

  const context: NativeResolverContext = {
    assets,
    assetExtensions: assetExts,
    invalidateCaches() {
      dirEntriesCache.clear();
      realPathCache.clear();
      packages.clear();
      pkgAliasCache.clear();
      options.adapter.invalidateCaches?.();
    },
  };

  // A dev server runs long enough for files to appear and disappear.
  const shared = options.dev || otherResolvers.after ? undefined : new SharedResolutions();

  type ResolveIdHook = Extract<NonNullable<Plugin["resolveId"]>, (...args: never[]) => unknown>;
  type ResolveArgs = [...Parameters<ResolveIdHook>, request: { isRenamed: boolean }];

  type ResolveAnswer = Awaited<ReturnType<ResolveIdHook>>;

  const replaceFile = (answer: ResolveAnswer, importer: string | undefined): ResolveAnswer => {
    if (!answer || !options.adapter.resolveFile || (typeof answer === "object" && answer.external)) return answer;
    const file = (typeof answer === "string" ? answer : answer.id).split("?")[0]!;
    if (file.startsWith("\0")) return answer;
    return options.adapter.resolveFile(file, importer, options) ?? answer;
  };

  const plugin: Plugin = {
    name: "vite-native:resolve",
    enforce: "pre",

    resolveId(source, importer, resolveOpts) {
      const request = { isRenamed: false };
      const resolveIt = () => resolveModule.call(this, source, importer, resolveOpts, request);
      const resolveAlone = () => resolveIt().then((result) => replaceFile(result, importer));
      if (!shared || !importer) return resolveAlone();
      const { kind, attributes = {} } = resolveOpts as { kind?: string; attributes?: Record<string, string> };
      const isPlain = !resolveOpts.isEntry && !resolveOpts.custom && Object.keys(attributes).length === 0;
      const key = isPlain ? shared.key(source, importer, kind) : undefined;
      if (!key) return resolveAlone();
      const answer = shared.get(key, importer);
      if (answer && !options.adapter.resolveId?.(source, importer, options)) return replaceFile(answer, importer);
      return resolveIt().then((result) => {
        // An earlier plugin has only seen the original name.
        if (result && !(request.isRenamed && otherResolvers.before))
          shared.set(key, importer, result as { id: string });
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
  ): Promise<ResolveAnswer> {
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
    const pkgAlias = lookupPackageAliasField(
      moduleName,
      importer,
      extensions,
      options.resolve.mainFields,
      pkgAliasCache,
    );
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
          extensions,
          undefined,
          dirEntriesCache,
          cachedRealOr,
        );
        if (hit) return hit;
      }
      if (moduleName === "react-native/asset-registry") {
        const hit = resolveWithPlatformExtensions(
          join(reactNativeRoot, "src/asset-registry"),
          extensions,
          undefined,
          dirEntriesCache,
          cachedRealOr,
        );
        if (hit) return hit;
        // Before 0.87, `Image` reads the registry of this separate package.
        return requireFromRn?.resolve("@react-native/assets-registry/registry");
      }
      if (moduleName.startsWith("react-native/Libraries/") || moduleName.startsWith("react-native/src/")) {
        const subpath = moduleName.slice("react-native/".length);
        const hit = resolveWithPlatformExtensions(
          join(reactNativeRoot, subpath),
          extensions,
          undefined,
          dirEntriesCache,
          cachedRealOr,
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
    let failure: unknown;
    const kind = (resolveOpts as { kind?: string }).kind === "require-call" ? "require" : "import";
    const packageName = moduleName.replace(/^node:/, "");
    const resolveFrom = async (from: string | undefined) => {
      let answer: typeof resolved = null;
      try {
        answer = await this.resolve(moduleName, from, { ...resolveOpts, skipSelf: true });
      } catch (error) {
        // Vite throws when `exports` do not have the path, and Rolldown finds nothing.
        failure = error;
      }
      if (!(isBare || moduleName.startsWith("#")) || !from || from.startsWith("\0")) return answer;
      if (!answer?.external) return packages.correct(answer, moduleName, from, kind);
      // Vite leaves out Node's own modules, where an app needs the installed package of that name.
      return packages.correct(null, packageName, from, kind) ?? answer;
    };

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
      } else if (moduleName.startsWith("./") || moduleName.startsWith("../") || isAbsolute(moduleName)) {
        const base = isAbsolute(moduleName)
          ? moduleName
          : importer && !importer.startsWith("\0")
            ? resolve(dirname(importer), moduleName)
            : undefined;
        const platHit = base
          ? resolveWithPlatformExtensions(base, extensions, importer, dirEntriesCache, cachedRealOr)
          : undefined;
        if (platHit) resolved = { id: platHit, external: false };
      }
    }

    if ((!resolved || resolved.external) && isBare)
      resolved = packages.resolveExtra(packageName, kind) ?? (await resolveFrom(appPkgAnchor)) ?? resolved;
    if (!resolved && failure) throw failure;
    if (!resolved || resolved.external) return resolved;

    let cleanPath = resolved.id.split("?")[0] ?? resolved.id;
    if (cleanPath.startsWith("\0")) return resolved;
    if (stripScriptQuery(resolved.id) !== cleanPath && !isAssetPath(resolved.id, assetExts)) return resolved;

    if (!isFileExactCase(cleanPath, dirEntriesCache)) {
      const ext = extname(cleanPath);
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
    if (fileLabel !== undefined) return registerStub(fileLabel);
    for (const dir of stubbedDirs) {
      if (cleanPath.startsWith(dir.prefix)) return registerStub(dir.label);
    }

    const hmrClient = replacedHmrClient(cleanPath);
    if (hmrClient) return hmrClient;

    return cleanPath === resolved.id ? resolved : cleanPath;
  }

  return { plugin, context };
}
