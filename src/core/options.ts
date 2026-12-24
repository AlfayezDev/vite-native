import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Plugin } from "vite";
import { reactNativeAdapter } from "../react-native/adapter.ts";
import { validateViteNativeOptions } from "../types/config.ts";
import type { ResolvedNativeOptions, ViteNativeOptions } from "./adapter.ts";
import { defaultMaxWorkers } from "./babel-pool.ts";
import { isUserNativePlugin } from "./user-plugins.ts";

export type UserViteNativeConfig = Partial<
  Pick<
    ViteNativeOptions,
    | "entryFile"
    | "assetExtensions"
    | "treeShakeReactNativeImports"
    | "maxWorkers"
    | "fastRefresh"
    | "worklets"
    | "reactCompiler"
    | "babel"
    | "routerRoot"
    | "routerImportMode"
    | "css"
    | "stubbedPackages"
    | "stubbedFiles"
    | "stubbedDirectories"
    | "singletons"
    | "resolve"
    | "adapter"
  >
> & {
  alias: Record<string, string>;
  define: Record<string, string>;
  /** The plugins of `vite.config`, without `viteNative()` and web-only ones. */
  plugins?: Plugin[];
  /** `vite.config` and the local files it imports. */
  configFiles?: string[];
};

const USER_VITE_CONFIG_FILES = [
  "vite.config.ts",
  "vite.config.mts",
  "vite.config.js",
  "vite.config.mjs",
  "vite.config.cjs",
] as const;

const SHARED_OPTION_KEYS = [
  "entryFile",
  "assetExtensions",
  "treeShakeReactNativeImports",
  "maxWorkers",
  "fastRefresh",
  "worklets",
  "reactCompiler",
  "babel",
  "routerRoot",
  "routerImportMode",
  "css",
  "stubbedPackages",
  "stubbedFiles",
  "stubbedDirectories",
  "singletons",
  "resolve",
  "adapter",
] as const;

type SharedKey = (typeof SHARED_OPTION_KEYS)[number];
type SharedOptions = Pick<UserViteNativeConfig, SharedKey>;

export const DEFAULT_SINGLETONS: readonly string[] = [
  "react",
  "react-native",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "expo",
  "expo-router",
  "expo-modules-core",
];

async function flattenPlugins(input: unknown, depth = 0): Promise<Array<Record<string, unknown>>> {
  if (depth > 4 || input == null) return [];
  const awaited = await input;
  if (Array.isArray(awaited)) {
    const out: Array<Record<string, unknown>> = [];
    for (const item of awaited) out.push(...(await flattenPlugins(item, depth + 1)));
    return out;
  }
  if (typeof awaited === "object") return [awaited as Record<string, unknown>];
  return [];
}

/**
 * Guards `Error.captureStackTrace` / `Error.prepareStackTrace` around Vite operations in Bun/JSC
 * after `@babel/core` installs `Error.prepareStackTrace`.
 */
export async function withViteSafeErrorCapture<T>(fn: () => Promise<T>): Promise<T> {
  const errCtor = Error as ErrorConstructor & {
    prepareStackTrace?: unknown;
    captureStackTrace?: (targetObject: object, constructorOpt?: unknown) => void;
  };
  const prevPrepare = errCtor.prepareStackTrace;
  const origCapture = errCtor.captureStackTrace;
  if (prevPrepare !== undefined) Reflect.deleteProperty(errCtor, "prepareStackTrace");
  if (typeof origCapture === "function") {
    errCtor.captureStackTrace = function safeCaptureStackTrace(targetObject: object, constructorOpt?: unknown) {
      try {
        origCapture.call(this, targetObject, constructorOpt);
      } catch {
        if (targetObject && typeof targetObject === "object") {
          (targetObject as { stack?: string }).stack = new Error().stack;
        }
      }
    };
  }
  try {
    return await fn();
  } finally {
    if (typeof origCapture === "function") errCtor.captureStackTrace = origCapture;
    if (prevPrepare !== undefined) errCtor.prepareStackTrace = prevPrepare;
  }
}

export async function loadVite(root: string): Promise<typeof import("vite")> {
  try {
    const viteEntry = createRequire(join(resolve(root), "package.json")).resolve("vite");
    return (await import(pathToFileURL(viteEntry).href)) as typeof import("vite");
  } catch {
    return await import("vite");
  }
}

export function mergeUserViteConfig<T extends Partial<SharedOptions>>(
  input: T,
  userConfig: Partial<SharedOptions>,
): T & SharedOptions {
  const merged = { ...input } as T & SharedOptions;
  for (const key of SHARED_OPTION_KEYS) {
    if (merged[key] === undefined && userConfig[key] !== undefined) {
      (merged as Record<string, unknown>)[key] = userConfig[key];
    }
  }
  return merged;
}

export function buildNativeDefines(
  options: Pick<ResolvedNativeOptions, "dev" | "platform" | "publicEnv">,
  extraDefine?: Readonly<Record<string, string>>,
): Record<string, string> {
  const mode = options.dev ? "development" : "production";
  const define: Record<string, string> = {
    ...extraDefine,
    __DEV__: JSON.stringify(options.dev),
    "process.env.NODE_ENV": JSON.stringify(mode),
    "process.env.EXPO_OS": JSON.stringify(options.platform),
    "import.meta.url": "globalThis.__ExpoImportMetaRegistry.url",
    global: "globalThis",
  };
  for (const [key, value] of Object.entries(options.publicEnv)) {
    const serialized = JSON.stringify(value);
    define[`process.env.${key}`] = serialized;
    define[`import.meta.env.${key}`] = serialized;
  }
  define["import.meta.env.DEV"] = JSON.stringify(options.dev);
  define["import.meta.env.PROD"] = JSON.stringify(!options.dev);
  define["import.meta.env.MODE"] = JSON.stringify(mode);
  return define;
}

const COPY_PROPS_RE =
  /(for\s*\(\s*let\s+([A-Za-z_$][\w$]*)\s+of\s+__getOwnPropNames\(([A-Za-z_$][\w$]*)\)\)[\s\S]{0,300}?:\s*)\(\)\s*=>\s*\3\[\2\],/g;
const UNSAFE_COPY_PROPS_RE =
  /for\s*\(\s*let\s+[A-Za-z_$][\w$]*\s+of\s+__getOwnPropNames\([^)]+\)\)[\s\S]{0,300}?:\s*\(\)\s*=>/;

/**
 * Patches esbuild/Rolldown's `__copyProps` helper for Hermes single-slot `for (let ...)` safety, and `__toESM` so that
 * a default import from `.mjs` and `"type": "module"` files respects `__esModule`, as it does in Metro.
 */
export function patchCopyPropsForHermes(code: string, bundler: string): string {
  if (!code.includes("var __copyProps")) return code;
  const patched = code
    .replace(COPY_PROPS_RE, "$1((__k) => () => $3[__k])($2),")
    .replace("isNodeMode || !mod || !mod.__esModule", "!mod || !mod.__esModule");
  if (UNSAFE_COPY_PROPS_RE.test(patched)) {
    throw new Error(`vite-native: failed to patch ${bundler} __copyProps for Hermes block-scoping safety`);
  }
  return patched;
}

export function isWebOnlyNativeAlias(key: string, replacement: string): boolean {
  const normTarget = replacement.replaceAll("\\", "/");
  return (
    (key === "react-native" || key.startsWith("react-native/")) &&
    (normTarget === "react-native-web" ||
      normTarget.startsWith("react-native-web/") ||
      normTarget.includes("/react-native-web/"))
  );
}

export async function loadUserViteNativeConfig(
  root: string,
  command: "serve" | "build",
): Promise<UserViteNativeConfig> {
  const empty: UserViteNativeConfig = { alias: {}, define: {} };
  const absRoot = resolve(root);
  if (!USER_VITE_CONFIG_FILES.some((file) => existsSync(join(absRoot, file)))) return empty;

  try {
    return await withViteSafeErrorCapture(async () => {
      const { loadConfigFromFile } = await loadVite(absRoot);
      if (!loadConfigFromFile) return empty;
      const result = await loadConfigFromFile(
        { command, mode: command === "serve" ? "development" : "production" },
        undefined,
        absRoot,
        "silent",
      );
      const config = result?.config;
      if (!config) return empty;

      const alias: Record<string, string> = {};
      const rawAlias = config.resolve?.alias;
      if (Array.isArray(rawAlias)) {
        for (const entry of rawAlias) {
          if (
            entry &&
            typeof entry.find === "string" &&
            typeof entry.replacement === "string" &&
            !isWebOnlyNativeAlias(entry.find, entry.replacement)
          ) {
            alias[entry.find] = entry.replacement;
          }
        }
      } else if (rawAlias && typeof rawAlias === "object") {
        for (const [k, v] of Object.entries(rawAlias)) {
          if (typeof v === "string" && !isWebOnlyNativeAlias(k, v)) alias[k] = v;
        }
      }

      const define: Record<string, string> = {};
      if (config.define && typeof config.define === "object") {
        for (const [k, v] of Object.entries(config.define)) {
          if (v !== undefined) define[k] = typeof v === "string" ? v : JSON.stringify(v);
        }
      }

      const extracted: Partial<SharedOptions> = {};
      const plugins = await flattenPlugins(config.plugins);
      for (const plugin of plugins) {
        const opts = plugin._viteNativeOptions as
          | (Partial<SharedOptions> & { alias?: Record<string, string> })
          | undefined;
        if (opts && typeof opts === "object") {
          for (const key of SHARED_OPTION_KEYS) {
            if (opts[key] !== undefined) (extracted as Record<string, unknown>)[key] = opts[key];
          }
          if (opts.alias && typeof opts.alias === "object") {
            Object.assign(alias, opts.alias);
          }
        }
      }

      return {
        ...extracted,
        alias,
        define,
        plugins: (plugins as unknown as Plugin[]).filter(isUserNativePlugin),
        configFiles: [result.path, ...result.dependencies],
      };
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`vite-native: could not load the Vite config in ${absRoot}: ${message}`, { cause: error });
  }
}

function parseDotEnvFile(file: string): Record<string, string> {
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  try {
    for (const rawLine of readFileSync(file, "utf8").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (/^[A-Za-z_$][\w$]*$/.test(key)) out[key] = val;
    }
  } catch {
    /* ignore */
  }
  return out;
}

function collectPublicEnv(root: string, extra: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  const isPublic = (key: string) =>
    key.startsWith("EXPO_PUBLIC_") || key.startsWith("PUBLIC_") || key.startsWith("VITE_");
  const dirs: string[] = [];
  let cur = root;
  for (let i = 0; i < 3; i++) {
    dirs.unshift(cur);
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  for (const dir of dirs) {
    for (const name of [".env", ".env.local"]) {
      for (const [key, value] of Object.entries(parseDotEnvFile(join(dir, name)))) {
        if (isPublic(key)) out[key] = value;
      }
    }
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && isPublic(key)) out[key] = value;
  }
  if (extra) {
    for (const [key, value] of Object.entries(extra)) out[key] = value;
  }
  return out;
}

const MIN_REACT_NATIVE_MINOR = 84;

/** Before 0.84, React Native's Hermes had no classes or private fields, and could not run this output. */
export function readReactNativeVersion(root: string): string | undefined {
  let version: string;
  try {
    ({ version } = createRequire(join(root, "package.json"))("react-native/package.json") as { version: string });
  } catch {
    return undefined;
  }
  const minor = Number(/^0\.(\d+)\./.exec(version)?.[1]);
  // Nightly versions are 0.0.0.
  if (minor > 0 && minor < MIN_REACT_NATIVE_MINOR) {
    throw new Error(`vite-native: found React Native ${version}, 0.${MIN_REACT_NATIVE_MINOR}+ is required`);
  }
  return version;
}

/**
 * What the default Metro config of the app would be: Expo's when it is installed, or else React Native's.
 * Metro 0.88 reads `exports` from the package's root, which Expo 59 and React Native 0.89 are the first to do.
 */
function metroDefaults(root: string, dev: boolean, reactNative: string | undefined) {
  try {
    const expo = createRequire(join(root, "package.json"))("expo/package.json") as { version: string };
    return {
      sourceExtensions: [".ts", ".tsx", ".mjs", ".js", ".jsx", ".json", ".cjs"],
      exportsFromPackageRoot: Number.parseInt(expo.version, 10) >= 59,
      inlinePlatform: dev ? (false as const) : ("all" as const),
      strictModules: true,
    };
  } catch {
    // Nightly versions are 0.0.0.
    const minor = Number(reactNative?.split(".")[1]);
    return {
      sourceExtensions: [".js", ".jsx", ".json", ".ts", ".tsx"],
      exportsFromPackageRoot: minor === 0 || minor >= 89,
      inlinePlatform: dev ? ("not-imported" as const) : ("react-native" as const),
      strictModules: false,
    };
  }
}

export function resolveNativeOptions(options: ViteNativeOptions): ResolvedNativeOptions {
  validateViteNativeOptions(options);
  const root = resolve(options.root ?? process.cwd());
  const dev = options.dev ?? false;
  const defaults = metroDefaults(root, dev, readReactNativeVersion(root));
  const singletons = options.singletons
    ? [...new Set([...DEFAULT_SINGLETONS, ...options.singletons])]
    : [...DEFAULT_SINGLETONS];

  return {
    root,
    platform: options.platform,
    dev,
    entryFile: options.entryFile,
    assetExtensions: options.assetExtensions ?? [],
    treeShakeReactNativeImports: options.treeShakeReactNativeImports ?? !dev,
    maxWorkers: Math.max(1, options.maxWorkers ?? defaultMaxWorkers()),
    fastRefresh: options.fastRefresh ?? true,
    worklets: options.worklets ?? "auto",
    reactCompiler: options.reactCompiler ?? "auto",
    babel: options.babel,
    routerRoot: options.routerRoot,
    routerImportMode: options.routerImportMode ?? "sync",
    css: options.css ?? "ignore",
    stubbedPackages: options.stubbedPackages ?? [],
    stubbedFiles: options.stubbedFiles ?? [],
    stubbedDirectories: options.stubbedDirectories ?? [],
    singletons,
    resolve: {
      conditions: ["react-native", ...(options.resolve?.conditions ?? [])],
      mainFields: options.resolve?.mainFields ?? ["react-native", "browser", "main"],
      exportsFromPackageRoot: options.resolve?.exportsFromPackageRoot ?? defaults.exportsFromPackageRoot,
      extraNodeModules: options.resolve?.extraNodeModules ?? {},
    },
    sourceExtensions: defaults.sourceExtensions,
    inlinePlatform: defaults.inlinePlatform,
    strictModules: defaults.strictModules,
    publicEnv: collectPublicEnv(root, options.env),
    cacheDir: options.cacheDir ?? join(root, ".vite-native", "cache"),
    resetCache: options.resetCache ?? false,
    adapter: options.adapter ?? reactNativeAdapter(),
  };
}
