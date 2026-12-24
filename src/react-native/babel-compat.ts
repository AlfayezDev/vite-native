import { join } from "node:path";
import type { SourceMapInput } from "@jridgewell/remapping";
import type { Plugin } from "vite";
import type { NativePlatform, ResolvedNativeOptions, WorkletsOption } from "../core/adapter.ts";
import { cachedAnalysis } from "../core/analysis-cache.ts";
import {
  babelEnvName,
  composeMaps,
  createBabelPluginResolver,
  readDiskCache,
  sha256Short,
  writeDiskCache,
} from "../core/babel.ts";
import { transformWithBabel } from "../core/babel-pool.ts";
import {
  type AstNode,
  isObjectPropertyNode,
  parseAstSync,
  readKeyName,
  readStringLiteral,
  stripTypeScriptFast,
} from "../core/oxc.ts";
import { applyReplacements, countLines, type Replacement } from "../core/replacements.ts";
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

const PLATFORM_MODULE_SOURCES = new Set([
  "react-native",
  "react-native/Libraries/Utilities/Platform",
  "react-native/Libraries/Utilities/Platform.js",
]);

function collectPatternNames(pattern: AstNode | undefined, out: Set<string>): void {
  if (!pattern) return;
  if (pattern.type === "Identifier" && typeof pattern.name === "string") {
    out.add(pattern.name);
    return;
  }
  if (pattern.type === "AssignmentPattern") {
    collectPatternNames(pattern.left as AstNode | undefined, out);
  } else if (pattern.type === "RestElement") {
    collectPatternNames(pattern.argument as AstNode | undefined, out);
  } else if (pattern.type === "ArrayPattern" && Array.isArray(pattern.elements)) {
    for (const el of pattern.elements as (AstNode | null)[]) {
      if (el) collectPatternNames(el, out);
    }
  } else if (pattern.type === "ObjectPattern" && Array.isArray(pattern.properties)) {
    for (const prop of pattern.properties as AstNode[]) {
      if (prop.type === "RestElement") collectPatternNames(prop.argument as AstNode | undefined, out);
      else collectPatternNames(prop.value as AstNode | undefined, out);
    }
  }
}

function collectRnPlatformBindings(program: AstNode): Set<string> {
  const bindings = new Set<string>();
  const body = Array.isArray(program.body) ? (program.body as AstNode[]) : [];
  for (const stmt of body) {
    if (stmt.type === "ImportDeclaration" && stmt.importKind !== "type") {
      const src = readStringLiteral(stmt.source as AstNode | undefined);
      if (!src || !PLATFORM_MODULE_SOURCES.has(src)) continue;
      const specs = Array.isArray(stmt.specifiers) ? (stmt.specifiers as AstNode[]) : [];
      for (const spec of specs) {
        if (spec.importKind === "type") continue;
        const local = spec.local as AstNode | undefined;
        if (!local || typeof local.name !== "string") continue;
        if (spec.type === "ImportDefaultSpecifier" && src !== "react-native") {
          bindings.add(local.name);
        } else if (spec.type === "ImportSpecifier") {
          const imported = readKeyName(spec.imported as AstNode | undefined);
          if (imported === "Platform") bindings.add(local.name);
        }
      }
    } else if (stmt.type === "VariableDeclaration" && Array.isArray(stmt.declarations)) {
      for (const decl of stmt.declarations as AstNode[]) {
        const init = decl.init as AstNode | undefined;
        const id = decl.id as AstNode | undefined;
        if (!init || !id) continue;
        // `const { Platform } = require("react-native")` or `const Platform = require("react-native/Libraries/Utilities/Platform")`
        const call =
          init.type === "CallExpression"
            ? init
            : init.type === "MemberExpression" &&
                (init.object as AstNode | undefined)?.type === "CallExpression" &&
                readKeyName(init.property as AstNode | undefined) === "Platform"
              ? (init.object as AstNode)
              : null;
        if (!call) continue;
        const callee = call.callee as AstNode | undefined;
        const args = Array.isArray(call.arguments) ? (call.arguments as AstNode[]) : [];
        if (!callee || callee.type !== "Identifier" || callee.name !== "require" || args.length !== 1) continue;
        const src = readStringLiteral(args[0]);
        if (!src || !PLATFORM_MODULE_SOURCES.has(src)) continue;

        if (init.type === "MemberExpression" && id.type === "Identifier" && typeof id.name === "string") {
          bindings.add(id.name);
        } else if (src !== "react-native" && id.type === "Identifier" && typeof id.name === "string") {
          bindings.add(id.name);
        } else if (id.type === "ObjectPattern" && Array.isArray(id.properties)) {
          for (const prop of id.properties as AstNode[]) {
            if (!isObjectPropertyNode(prop) || prop.computed) continue;
            if (readKeyName(prop.key as AstNode | undefined) !== "Platform") continue;
            const val = prop.value as AstNode | undefined;
            if (val?.type === "Identifier" && typeof val.name === "string") bindings.add(val.name);
          }
        }
      }
    }
  }
  return bindings;
}

function collectBlockDeclarations(stmts: readonly AstNode[]): Set<string> {
  const names = new Set<string>();
  for (const stmt of stmts) {
    if (stmt.type === "VariableDeclaration" && Array.isArray(stmt.declarations)) {
      for (const d of stmt.declarations as AstNode[]) collectPatternNames(d.id as AstNode | undefined, names);
    } else if (
      (stmt.type === "FunctionDeclaration" || stmt.type === "ClassDeclaration") &&
      (stmt.id as AstNode | undefined)?.type === "Identifier"
    ) {
      const name = (stmt.id as AstNode).name;
      if (typeof name === "string") names.add(name);
    }
  }
  return names;
}

/**
 * Scope-safe constant folding for React Native's `Platform.select({ ios, android, native, default })`
 * and `Platform.OS` in production. Only folds verified imports of `Platform` from `react-native`
 * (including aliases like `import { Platform as RNPlatform }`) and never touches shadowed local bindings.
 */
export function foldPlatformSelect(
  code: string,
  id: string,
  platform: NativePlatform,
  projectRoot?: string,
): string | null {
  const edits = findPlatformConstants(code, id, platform, projectRoot);
  return edits.length === 0 ? null : applyReplacements(code, edits);
}

const mayUsePlatform = (code: string): boolean =>
  code.includes("react-native") && (code.includes(".select") || code.includes(".OS"));

function findPlatformConstants(
  code: string,
  id: string,
  platform: NativePlatform,
  projectRoot?: string,
): Replacement[] {
  if (!mayUsePlatform(code)) return [];
  const parsed = parseAstSync(code, id, { sourceType: "unambiguous", allowReturnOutsideFunction: true, projectRoot });
  if (!parsed) return [];

  const platformNames = collectRnPlatformBindings(parsed.program);
  if (platformNames.size === 0) return [];

  const replacements: Replacement[] = [];

  const visit = (node: AstNode, shadowed: Set<string>, parent?: AstNode, parentKey?: string): void => {
    if (!node || typeof node !== "object" || typeof node.type !== "string") return;

    // 1. Fold `Platform.select({ ios, android, native, default })`
    if (node.type === "CallExpression" && node.start != null && node.end != null) {
      const callee = node.callee as AstNode | undefined;
      if (
        callee?.type === "MemberExpression" &&
        !callee.computed &&
        (callee.object as AstNode | undefined)?.type === "Identifier" &&
        typeof (callee.object as AstNode).name === "string" &&
        platformNames.has((callee.object as AstNode).name as string) &&
        !shadowed.has((callee.object as AstNode).name as string) &&
        (callee.property as AstNode | undefined)?.type === "Identifier" &&
        (callee.property as AstNode).name === "select"
      ) {
        const args = Array.isArray(node.arguments) ? (node.arguments as AstNode[]) : [];
        const obj = args.length === 1 ? args[0] : undefined;
        if (obj?.type === "ObjectExpression" && Array.isArray(obj.properties)) {
          const byKey = new Map<string, AstNode>();
          let canFold = true;
          for (const prop of obj.properties as AstNode[]) {
            if (
              !isObjectPropertyNode(prop) ||
              prop.computed ||
              prop.method ||
              (prop.shorthand === undefined && prop.type === "SpreadElement")
            ) {
              canFold = false;
              break;
            }
            const key = readKeyName(prop.key as AstNode | undefined);
            const value = prop.value as AstNode | undefined;
            if (!key || !value || value.start == null || value.end == null) {
              canFold = false;
              break;
            }
            byKey.set(key, value);
          }
          if (canFold) {
            const picked = byKey.get(platform) ?? byKey.get("native") ?? byKey.get("default");
            const linesBefore = picked ? "\n".repeat(countLines(code.slice(node.start, picked.start!))) : "";
            const text = picked ? `(${linesBefore}${code.slice(picked.start!, picked.end!)})` : "undefined";
            replacements.push({ start: node.start, end: node.end, text });
            return;
          }
        }
      }
    }

    // 2. Fold read-only `Platform.OS` expressions (skip assignment targets like `Platform.OS = ...`)
    if (
      node.type === "MemberExpression" &&
      !node.computed &&
      node.start != null &&
      node.end != null &&
      !(parent?.type === "AssignmentExpression" && parentKey === "left") &&
      !(parent?.type === "UpdateExpression" && parentKey === "argument")
    ) {
      const obj = node.object as AstNode | undefined;
      const prop = node.property as AstNode | undefined;
      if (
        obj?.type === "Identifier" &&
        typeof obj.name === "string" &&
        platformNames.has(obj.name) &&
        !shadowed.has(obj.name) &&
        prop?.type === "Identifier" &&
        prop.name === "OS"
      ) {
        replacements.push({ start: node.start, end: node.end, text: JSON.stringify(platform) });
        return;
      }
    }

    // Track lexical/function scope shadowing
    let nextShadowed = shadowed;
    const addShadowed = (names: Iterable<string>) => {
      for (const n of names) {
        if (platformNames.has(n)) {
          if (nextShadowed === shadowed) nextShadowed = new Set(shadowed);
          nextShadowed.add(n);
        }
      }
    };

    if (
      node.type === "FunctionDeclaration" ||
      node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression"
    ) {
      const localNames = new Set<string>();
      if ((node.id as AstNode | undefined)?.type === "Identifier" && typeof (node.id as AstNode).name === "string") {
        localNames.add((node.id as AstNode).name as string);
      }
      if (Array.isArray(node.params)) {
        for (const p of node.params as AstNode[]) collectPatternNames(p, localNames);
      }
      addShadowed(localNames);
    } else if (node.type === "CatchClause") {
      const localNames = new Set<string>();
      collectPatternNames(node.param as AstNode | undefined, localNames);
      addShadowed(localNames);
    } else if (node.type === "BlockStatement" && Array.isArray(node.body)) {
      addShadowed(collectBlockDeclarations(node.body as AstNode[]));
    } else if (
      (node.type === "ForStatement" || node.type === "ForInStatement" || node.type === "ForOfStatement") &&
      ((node.init as AstNode | undefined)?.type === "VariableDeclaration" ||
        (node.left as AstNode | undefined)?.type === "VariableDeclaration")
    ) {
      const decl = (node.init ?? node.left) as AstNode;
      addShadowed(collectBlockDeclarations([decl]));
    }

    for (const [key, val] of Object.entries(node)) {
      if (key === "start" || key === "end" || key === "loc" || key === "range") continue;
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === "object" && typeof (item as AstNode).type === "string") {
            visit(item as AstNode, nextShadowed, node, key);
          }
        }
      } else if (val && typeof val === "object" && typeof (val as AstNode).type === "string") {
        visit(val as AstNode, nextShadowed, node, key);
      }
    }
  };

  visit(parsed.program, new Set<string>());

  return replacements;
}

/** Creates selective Babel plugins for Worklets/Reanimated, React Compiler, user Babel plugins, and prod `Platform.select`. */
export function createReactBabelCompatPlugins(options: ResolvedNativeOptions): Plugin[] {
  const tryResolve = createBabelPluginResolver(options.root);
  const plugins: Plugin[] = [];
  const envName = babelEnvName(options.dev);
  const babelCacheDir = join(options.cacheDir, "babel-compat");

  const reactCompiler = resolveReactCompilerConfig(options, tryResolve);
  const worklets = resolveWorkletsConfig(options.worklets, tryResolve);
  const userBabel = options.babel?.plugins && options.babel.plugins.length > 0 ? options.babel : undefined;

  if (reactCompiler || worklets || userBabel) {
    const handler = async (rawCode: string, rawId: string) => {
      const id = rawId.split("?")[0] ?? rawId;
      const norm = id.replaceAll("\\", "/");
      const isNodeMod = norm.includes("/node_modules/");

      const activePlugins: unknown[] = [];

      if (reactCompiler && !isNodeMod) {
        const { pluginPath, pluginOptions } = reactCompiler;
        const { sources } = pluginOptions;
        if (typeof sources !== "function") activePlugins.push([pluginPath, pluginOptions]);
        // Asked here, since a function cannot go to a worker thread. An empty string matches every file.
        else if (sources(id)) activePlugins.push([pluginPath, { ...pluginOptions, sources: [""] }]);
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
        "babel-compat-v4",
        options.dev ? "dev" : "prod",
        envName,
        process.env.NODE_ENV ?? "",
        options.platform,
        // Options may hold functions, such as React Compiler's `sources`.
        JSON.stringify(activePlugins, (_, v) => (typeof v === "function" || v instanceof RegExp ? String(v) : v)),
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
      const res = await transformWithBabel(options, inputCode, {
        filename: id,
        envName,
        babelrc: false,
        configFile: false,
        // Release builds edit the result without a source map, which needs statements on their own lines.
        compact: options.dev,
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
    };
    const id = { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/] };
    const inPackage = /[\\/]node_modules[\\/]/;
    // Packages only take part when they contain worklets, unless the app selects files itself.
    const selectsFiles = Boolean(userBabel?.include?.length || worklets?.include.length);
    plugins.push(
      {
        name: "vite-native:react-babel-compat",
        transform: { filter: { id: selectsFiles ? id : { ...id, exclude: [...id.exclude, inPackage] } }, handler },
      },
      ...(worklets && !selectsFiles
        ? [
            {
              name: "vite-native:react-babel-compat-packages",
              transform: {
                filter: {
                  id: { include: /[\\/]node_modules[\\/].*\.[cm]?[jt]sx?$/, exclude: id.exclude },
                  code: { include: WORKLET_PREFILTER_RE },
                },
                handler,
              },
            },
          ]
        : []),
    );
  }

  if (!options.dev) {
    plugins.push({
      name: "vite-native:platform-select-fold",
      transform: {
        filter: {
          id: { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/] },
          code: { include: /\.(?:select|OS)\b/ },
        },
        handler(rawCode, rawId) {
          if (!mayUsePlatform(rawCode)) return null;
          const id = rawId.split("?")[0] ?? rawId;
          const edits = cachedAnalysis(options, `platform-${options.platform}`, rawCode, id, () =>
            findPlatformConstants(rawCode, id, options.platform, options.root),
          );
          return edits.length === 0 ? null : { code: applyReplacements(rawCode, edits), map: null };
        },
      },
    });
  }

  return plugins;
}
