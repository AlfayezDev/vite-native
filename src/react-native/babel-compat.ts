import { join } from "node:path";
import type { SourceMapInput } from "@jridgewell/remapping";
import type { Plugin } from "vite";
import type { NativePlatform, ResolvedNativeOptions, WorkletsOption } from "../core/adapter.ts";
import {
  composeMaps,
  createBabelPluginResolver,
  readDiskCache,
  runBabelTransform,
  sha256Short,
  writeDiskCache,
} from "../core/babel.ts";
import {
  type AstNode,
  isObjectPropertyNode,
  parseAstSync,
  readKeyName,
  stripTypeScriptFast,
  walkAst,
} from "../core/oxc.ts";
import { toTransformResult } from "../types/rolldown.ts";
import { readExpoAppConfigSafe } from "./expo-router.ts";

const WORKLET_PREFILTER_RE =
  /['"]worklet['"]|\b(?:useAnimatedStyle|useDerivedValue|useFrameCallback|useAnimatedScrollHandler|useAnimatedReaction|useAnimatedProps|useAnimatedGestureHandler|useAnimatedKeyboard|useWorkletCallback|runOnUI|runOnJS|scheduleOnUI|scheduleOnRN|createWorkletRuntime|runOnRuntime|executeOnUIRuntimeSync|useEvent|withTiming|withSpring|withDecay|withSequence|withDelay|withRepeat|withClamp)\b|Gesture\.(?:Pan|Tap|Pinch|Rotation|Fling|LongPress|Hover|Manual|Native|Race|Simultaneous|Exclusive)\b/;

function resolveWorkletsConfig(
  option: WorkletsOption,
  tryResolve: (name: string) => string | undefined,
): { pluginPath: string; include: readonly RegExp[]; all: boolean } | null {
  const enabled = typeof option === "object" ? (option.enabled ?? "auto") : option;
  if (enabled === false) return null;
  const pluginPath = tryResolve("react-native-worklets/plugin") ?? tryResolve("react-native-reanimated/plugin");
  if (!pluginPath) {
    if (enabled === true) {
      throw new Error(
        "vite-native: `worklets: true` was set, but neither `react-native-worklets/plugin` nor `react-native-reanimated/plugin` is installed",
      );
    }
    return null;
  }
  return {
    pluginPath,
    include: typeof option === "object" ? (option.include ?? []) : [],
    all: typeof option === "object" ? Boolean(option.all) : false,
  };
}

function resolveReactCompilerConfig(
  options: ResolvedNativeOptions,
  tryResolve: (name: string) => string | undefined,
): { pluginPath: string; pluginOptions: Record<string, unknown> } | null {
  const setting = options.reactCompiler;
  if (setting === false) return null;
  let enabled = setting !== "auto";
  if (setting === "auto") {
    const exp = readExpoAppConfigSafe(options.root);
    const experiments = exp?.experiments as { reactCompiler?: unknown } | undefined;
    enabled = Boolean(experiments?.reactCompiler);
  }
  if (!enabled) return null;
  const pluginPath = tryResolve("babel-plugin-react-compiler");
  if (!pluginPath) {
    if (setting !== "auto") {
      throw new Error("vite-native: `reactCompiler` is enabled, but `babel-plugin-react-compiler` is not installed");
    }
    return null;
  }
  const userOpts = typeof setting === "object" && setting !== null ? setting : {};
  return {
    pluginPath,
    pluginOptions: {
      target: "19",
      panicThreshold: options.dev ? undefined : "NONE",
      ...userOpts,
    },
  };
}

/**
 * Constant-folds static `Platform.select({ ios: A, android: B, native: C, default: D })` calls in production
 * so Rolldown tree-shakes dead platform branches cleanly.
 */
export function foldPlatformSelect(
  code: string,
  id: string,
  platform: NativePlatform,
  projectRoot?: string,
): string | null {
  if (!code.includes("Platform.select")) return null;
  const parsed = parseAstSync(code, id, { sourceType: "unambiguous", allowReturnOutsideFunction: true, projectRoot });
  if (!parsed) return null;

  const replacements: Array<{ start: number; end: number; text: string }> = [];
  walkAst(parsed.program, (node) => {
    if (node.type !== "CallExpression" || node.start == null || node.end == null) return;
    const callee = node.callee as AstNode | undefined;
    if (
      !callee ||
      callee.type !== "MemberExpression" ||
      callee.computed ||
      (callee.object as AstNode | undefined)?.type !== "Identifier" ||
      (callee.object as AstNode).name !== "Platform" ||
      (callee.property as AstNode | undefined)?.type !== "Identifier" ||
      (callee.property as AstNode).name !== "select"
    )
      return;

    const args = Array.isArray(node.arguments) ? (node.arguments as AstNode[]) : [];
    if (args.length !== 1) return;
    const obj = args[0];
    if (!obj || obj.type !== "ObjectExpression" || !Array.isArray(obj.properties)) return;

    const props = obj.properties as AstNode[];
    const byKey = new Map<string, AstNode>();
    for (const prop of props) {
      if (
        !isObjectPropertyNode(prop) ||
        prop.computed ||
        prop.method ||
        (prop.shorthand === undefined && prop.type === "SpreadElement")
      ) {
        return; // Bail if spread, getter/setter, computed key, or method
      }
      const key = readKeyName(prop.key as AstNode | undefined);
      const value = prop.value as AstNode | undefined;
      if (!key || !value || value.start == null || value.end == null) return;
      byKey.set(key, value);
    }

    const picked = byKey.get(platform) ?? byKey.get("native") ?? byKey.get("default");
    const replacementText = picked ? `(${code.slice(picked.start!, picked.end!)})` : "undefined";
    replacements.push({ start: node.start, end: node.end, text: replacementText });
    return false;
  });

  if (replacements.length === 0) return null;
  replacements.sort((a, b) => b.start - a.start || b.end - a.end);
  let out = code;
  let lastStart = Number.POSITIVE_INFINITY;
  for (const rep of replacements) {
    if (rep.end > lastStart) continue;
    out = out.slice(0, rep.start) + rep.text + out.slice(rep.end);
    lastStart = rep.start;
  }
  return out;
}

/** Creates selective Babel plugins for Worklets/Reanimated, React Compiler, user Babel plugins, and prod `Platform.select`. */
export function createReactBabelCompatPlugins(options: ResolvedNativeOptions): Plugin[] {
  const tryResolve = createBabelPluginResolver(options.root);
  const plugins: Plugin[] = [];
  const babelCacheDir = join(options.cacheDir, "babel-compat");

  const reactCompiler = resolveReactCompilerConfig(options, tryResolve);
  const worklets = resolveWorkletsConfig(options.worklets, tryResolve);
  const userBabel = options.babel?.plugins && options.babel.plugins.length > 0 ? options.babel : undefined;

  if (reactCompiler || worklets || userBabel) {
    plugins.push({
      name: "vite-native:react-babel-compat",
      transform: {
        filter: {
          id: { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/] },
        },
        handler(rawCode, rawId) {
          const id = rawId.split("?")[0] ?? rawId;
          const norm = id.replaceAll("\\", "/");
          const isNodeMod = norm.includes("/node_modules/");

          const activePlugins: unknown[] = [];

          if (reactCompiler && !isNodeMod) {
            activePlugins.push([reactCompiler.pluginPath, reactCompiler.pluginOptions]);
          }

          if (userBabel) {
            const excluded = userBabel.exclude?.some((re) => re.test(norm)) ?? false;
            const included =
              !excluded &&
              (userBabel.include && userBabel.include.length > 0
                ? userBabel.include.some((re) => re.test(norm) || re.test(rawCode))
                : !isNodeMod);
            if (included && userBabel.plugins) {
              for (const spec of userBabel.plugins) {
                if (typeof spec === "string") {
                  activePlugins.push(tryResolve(spec) ?? spec);
                } else {
                  activePlugins.push([tryResolve(spec[0]) ?? spec[0], spec[1]]);
                }
              }
            }
          }

          if (worklets) {
            const matchWorklet =
              (worklets.all && !isNodeMod) ||
              WORKLET_PREFILTER_RE.test(rawCode) ||
              worklets.include.some((re) => re.test(norm) || re.test(rawCode));
            if (matchWorklet) {
              activePlugins.push(worklets.pluginPath);
            }
          }

          if (activePlugins.length === 0) return null;

          const key = sha256Short(
            "babel-compat-v2",
            options.dev ? "dev" : "prod",
            options.platform,
            JSON.stringify(activePlugins),
            id,
            rawCode,
          );
          const isTs = /\.m?ts$/.test(id) || /\.cts$/.test(id);
          const isTsx = id.endsWith(".tsx");
          const outModuleType = isTsx ? ("jsx" as const) : isTs ? ("js" as const) : undefined;
          const cached = readDiskCache(babelCacheDir, key, options.resetCache);
          if (cached) return toTransformResult(cached.code, cached.map, outModuleType);

          // Strip TypeScript first via Rust Oxc so worklets/Babel never leaves dangling TS function overloads
          // (`export function f(): T;` + `export const f = ...`) or trips on `.ts` angle-bracket casts (`<Type>{}`).
          const maps: (SourceMapInput | null | undefined)[] = [];
          let inputCode = rawCode;
          if (isTs || isTsx) {
            const stripped = stripTypeScriptFast(id, rawCode, options.root);
            inputCode = stripped.code;
            if (stripped.map) maps.push(stripped.map);
          }

          const parserPlugins: string[] = isTs ? [] : ["jsx"];
          const res = runBabelTransform(options.root, inputCode, {
            filename: id,
            babelrc: false,
            configFile: false,
            compact: true,
            sourceMaps: true,
            parserOpts: { plugins: parserPlugins },
            plugins: activePlugins,
          });
          if (res?.code == null) return null;
          if (res.map) maps.push(res.map as SourceMapInput);
          const composed = composeMaps(maps);
          const entry = { code: res.code, map: composed };
          writeDiskCache(babelCacheDir, key, entry);
          return toTransformResult(entry.code, entry.map, outModuleType);
        },
      },
    });
  }

  if (!options.dev) {
    plugins.push({
      name: "vite-native:platform-select-fold",
      transform: {
        filter: {
          id: { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/] },
          code: { include: /Platform\.select/ },
        },
        handler(rawCode, rawId) {
          const folded = foldPlatformSelect(rawCode, rawId.split("?")[0] ?? rawId, options.platform, options.root);
          return folded === null ? null : { code: folded, map: null };
        },
      },
    });
  }

  return plugins;
}
