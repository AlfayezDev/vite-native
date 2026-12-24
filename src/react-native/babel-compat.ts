import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SourceMapInput } from "@jridgewell/remapping";
import type { Plugin } from "vite";
import type { InlinePlatform, NativePlatform, ResolvedNativeOptions, WorkletsOption } from "../core/adapter.ts";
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
import { applyReplacements, type Replacement } from "../core/replacements.ts";
import { toTransformResult } from "../types/rolldown.ts";
import { readExpoAppConfigSafe } from "./expo-router.ts";

/** Everything that makes the Worklets plugin change a file. */
export const WORKLET_PREFILTER_RE =
  /['"]worklet['"]|__workletClass|\.\s*withCallback\b|\b(?:useAnimated(?:Style|Props|Reaction|ScrollHandler|GestureHandler|Keyboard)|createAnimatedPropAdapter|useDerivedValue|useFrameCallback|useWorkletCallback|use(?:Tap|Pan|Pinch|Rotation|Fling|LongPress|Native|Manual|Hover)Gesture|runOnUI(?:Sync|Async)?|runOnJS|(?:run|schedule)OnRuntime(?:Sync|Async)?(?:WithId)?|scheduleOn(?:UI|RN)|createWorkletRuntime|executeOnUIRuntimeSync|useEvent|with(?:Timing|Spring|Decay|Sequence|Delay|Repeat|Clamp))\b|\bGesture\s*\.\s*(?:Pan|Tap|Pinch|Rotation|Fling|LongPress|ForceTouch|Hover|Manual|Native|Race|Simultaneous|Exclusive)\b/;
/** `style={{ width: shared.value }}`, which the plugin turns into a warning in development. */
const INLINE_STYLE_RE = /:\s*[\w$.]+\.value\b/;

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
  const userOpts: Record<string, unknown> = typeof setting === "object" && setting !== null ? setting : {};
  const optOut = (userOpts.customOptOutDirectives ?? []) as string[];
  return {
    pluginPath,
    pluginOptions: {
      target: "19",
      panicThreshold: options.dev ? undefined : "NONE",
      ...userOpts,
      ...(options.babelPreset === "expo"
        ? {
            environment: { enableResetCacheOnSourceFileChanges: options.dev, ...(userOpts.environment as object) },
            customOptOutDirectives: [...new Set(["widget", "use no memo", "use no forget", ...optOut])],
          }
        : {}),
    },
  };
}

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

function collectBlockDeclarations(statements: readonly (AstNode | null)[], out: Set<string>): void {
  for (const statement of statements) {
    if (statement?.type === "VariableDeclaration") {
      for (const { id } of statement.declarations as AstNode[]) collectPatternNames(id as AstNode, out);
    } else if (statement?.type === "FunctionDeclaration" || statement?.type === "ClassDeclaration") {
      collectPatternNames(statement.id as AstNode | undefined, out);
    }
  }
}

function isPlatformMember(value: unknown, property: "OS" | "select"): boolean {
  const node = value as AstNode;
  if (node.type !== "MemberExpression" || node.optional) return false;
  const object = node.object as AstNode;
  const key = node.property as AstNode;
  const name = node.computed ? readStringLiteral(key) : readKeyName(key);
  return object.type === "Identifier" && object.name === "Platform" && name === property;
}

function findImportSource(program: AstNode, name: string): string | null {
  for (const statement of program.body as AstNode[]) {
    if (statement.type !== "ImportDeclaration") continue;
    const locals = (statement.specifiers as AstNode[]).map(({ local }) => (local as AstNode).name);
    if (locals.includes(name)) return readStringLiteral(statement.source as AstNode);
  }
  return null;
}

/** The property for the platform, `undefined` when there is none, or `null` when that is only known at runtime. */
function pickArm(arms: AstNode, platform: NativePlatform): AstNode | undefined | null {
  const byName = new Map<string | null, AstNode>();
  for (const arm of arms.properties as AstNode[]) {
    if (!isObjectPropertyNode(arm) || arm.computed) return null;
    byName.set(readKeyName(arm.key as AstNode), arm);
  }
  return byName.has(null) ? null : (byName.get(platform) ?? byName.get("native") ?? byName.get("default"));
}

/**
 * Replaces `Platform.OS` and `Platform.select({ ios, android, native, default })` as Metro does: wherever the name is
 * `Platform`, even if it is not React Native's. So code for the other platform is neither run nor bundled. Unlike
 * Expo's Babel preset, this leaves a parameter or a local variable of that name alone.
 */
export function foldPlatformSelect(
  code: string,
  id: string,
  platform: NativePlatform,
  projectRoot?: string,
  inline: InlinePlatform = "all",
): string | null {
  const edits = findPlatformConstants(code, id, platform, projectRoot, inline);
  return edits.length === 0 ? null : applyReplacements(code, edits);
}

const PLATFORM_RE = /\bPlatform\s*(?:\.\s*(?:select|OS)\b|\[)/;
/** `Platform` reached through a namespace, another name, `require` or its own file. */
const INDIRECT_PLATFORM_RE =
  /\.\s*Platform\b|\bPlatform\s*:|\bPlatform\s+as\b|require\(\s*['"]react-native['"/]|['"]react-native\/Libraries\/Utilities\/Platform['"]/;

function findPlatformConstants(
  code: string,
  id: string,
  platform: NativePlatform,
  projectRoot: string | undefined,
  inline: InlinePlatform,
): Replacement[] {
  if (!PLATFORM_RE.test(code)) return [];
  const parsed = parseAstSync(code, id, { sourceType: "unambiguous", allowReturnOutsideFunction: true, projectRoot });
  if (!parsed) return [];
  if (inline !== "all") {
    const source = findImportSource(parsed.program, "Platform");
    const isOwn = /[\\/]node_modules[\\/]react-native[\\/]/.test(id) && /^\.{1,2}\/(.*\/)?Platform$/.test(source ?? "");
    const isReactNative = isOwn || /^react-native(\/|$)/.test(source ?? "");
    if (source !== null && !(inline === "react-native" && isReactNative)) return [];
  }

  const replacements: Replacement[] = [];

  const visit = (node: AstNode, isShadowed: boolean, parent?: AstNode, parentKey?: string): void => {
    if (node.type === "CallExpression" && !node.optional && !isShadowed && isPlatformMember(node.callee, "select")) {
      const [arms] = node.arguments as AstNode[];
      const picked = arms?.type === "ObjectExpression" ? pickArm(arms, platform) : null;
      if (picked === undefined) {
        replacements.push({ start: node.start!, end: node.end!, text: "undefined" });
        return;
      }
      if (picked) {
        const value = picked.method ? picked : (picked.value as AstNode);
        const key = JSON.stringify(readKeyName(picked.key as AstNode));
        replacements.push(
          { start: node.start!, end: value.start!, text: picked.method ? "({" : "(" },
          { start: value.end!, end: node.end!, text: picked.method ? `})[${key}]` : ")" },
        );
        visit(value, isShadowed, picked, "value");
        return;
      }
    }

    const isWritten =
      (parent?.type === "AssignmentExpression" && parentKey === "left") || parent?.type === "UpdateExpression";
    if (!isShadowed && !isWritten && isPlatformMember(node, "OS") && (inline === "all" || !node.computed)) {
      replacements.push({ start: node.start!, end: node.end!, text: JSON.stringify(platform) });
      return;
    }

    const declared = new Set<string>();
    if (/Function/.test(node.type)) {
      collectPatternNames(node.id as AstNode | undefined, declared);
      for (const param of (node.params as AstNode[] | undefined) ?? []) collectPatternNames(param, declared);
    } else if (node.type === "CatchClause") {
      collectPatternNames(node.param as AstNode | undefined, declared);
    } else if (node.type === "BlockStatement") {
      collectBlockDeclarations(node.body as AstNode[], declared);
    } else if (/^For/.test(node.type)) {
      collectBlockDeclarations([(node.init ?? node.left) as AstNode], declared);
    }
    const isInnerShadowed = isShadowed || declared.has("Platform");

    for (const [key, val] of Object.entries(node)) {
      if (key === "start" || key === "end" || key === "loc" || key === "range") continue;
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === "object" && typeof (item as AstNode).type === "string") {
            visit(item as AstNode, isInnerShadowed, node, key);
          }
        }
      } else if (val && typeof val === "object" && typeof (val as AstNode).type === "string") {
        visit(val as AstNode, isInnerShadowed, node, key);
      }
    }
  };

  visit(parsed.program, false);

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

      const compilerPlugins: unknown[] = [];
      const activePlugins: unknown[] = [];

      if (reactCompiler && !isNodeMod) {
        const { pluginPath, pluginOptions } = reactCompiler;
        const { sources } = pluginOptions;
        if (typeof sources !== "function") compilerPlugins.push([pluginPath, pluginOptions]);
        // Asked here, since a function cannot go to a worker thread. An empty string matches every file.
        else if (sources(id)) compilerPlugins.push([pluginPath, { ...pluginOptions, sources: [""] }]);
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
          (options.dev && rawCode.includes("style=") && INLINE_STYLE_RE.test(rawCode)) ||
          worklets.include.some((re) => re.test(norm) || re.test(rawCode));
        if (matchWorklet) {
          activePlugins.push(worklets.pluginPath);
        }
      }

      if (compilerPlugins.length + activePlugins.length === 0) return null;

      const key = sha256Short(
        "babel-compat-v5",
        options.dev ? "dev" : "prod",
        envName,
        process.env.NODE_ENV ?? "",
        options.platform,
        // Options may hold functions, such as React Compiler's `sources`.
        JSON.stringify([compilerPlugins, activePlugins], (_, v) =>
          typeof v === "function" || v instanceof RegExp ? String(v) : v,
        ),
        id,
        rawCode,
      );
      const isTs = /\.m?ts$/.test(id) || /\.cts$/.test(id);
      const isTsx = id.endsWith(".tsx");
      const outModuleType = isTsx ? ("jsx" as const) : isTs ? ("js" as const) : undefined;
      const cached = readDiskCache(babelCacheDir, key, options.resetCache);
      if (cached) return toTransformResult(cached.code, cached.map, outModuleType);

      const maps: (SourceMapInput | null | undefined)[] = [];
      const runBabel = async (code: string, parserPlugins: string[], plugins: unknown[]): Promise<string | null> => {
        const res = await transformWithBabel(options, code, {
          filename: id,
          envName,
          babelrc: false,
          configFile: false,
          // Release builds edit the result without a source map, which needs statements on their own lines.
          compact: options.dev,
          sourceMaps: true,
          parserOpts: { plugins: parserPlugins },
          plugins,
        });
        if (res?.code == null) return null;
        if (res.map) maps.push(res.map as SourceMapInput);
        return res.code;
      };

      // A plugin of the app may want the other decorators.
      const decorators = userBabel ? [] : ["decorators-legacy"];
      let code: string | null = rawCode;
      let plugins = [...compilerPlugins, ...activePlugins];
      if (isTs || isTsx) {
        // React Compiler memoizes `(a as B).c` by `a`, but `a.c` by `a.c`, so it has to see the types, as in Metro.
        if (compilerPlugins.length > 0) {
          code = await runBabel(code, ["typescript", "decorators-legacy", ...(isTs ? [] : ["jsx"])], compilerPlugins);
          if (code === null) return null;
        }
        // The Worklets plugin leaves dangling overloads (`export function f(): T;` + `export const f = ...`) behind and
        // trips on `.ts` angle-bracket casts (`<Type>{}`).
        const stripped = stripTypeScriptFast(id, code, options.root);
        code = stripped.code;
        if (stripped.map) maps.push(stripped.map);
        plugins = activePlugins;
      }
      if (plugins.length > 0) code = await runBabel(code, [...decorators, ...(isTs ? [] : ["jsx"])], plugins);
      if (code === null) return null;
      const composed = composeMaps(maps);
      const entry = { code, map: composed };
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
                  code: { include: options.dev ? [WORKLET_PREFILTER_RE, INLINE_STYLE_RE] : WORKLET_PREFILTER_RE },
                },
                handler,
              },
            },
          ]
        : []),
    );
  }

  if (options.inlinePlatform) {
    // React Native 0.89 and later follow `Platform` through the file. Only few files need its plugin for that.
    const preset = options.babelPreset === "react-native" ? tryResolve("@react-native/babel-preset") : undefined;
    const inlinePlugin = preset ? join(dirname(preset), "inline-platform-plugin.js") : "";
    const hasInlinePlugin = existsSync(inlinePlugin);
    plugins.push({
      name: "vite-native:platform-select-fold",
      transform: {
        filter: {
          id: { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/] },
          code: { include: hasInlinePlugin ? /\bPlatform\b/ : PLATFORM_RE },
        },
        async handler(rawCode, rawId) {
          const id = rawId.split("?")[0] ?? rawId;
          let code = rawCode;
          let map: SourceMapInput | null = null;
          if (hasInlinePlugin && INDIRECT_PLATFORM_RE.test(code) && /\b(?:select|OS)\b/.test(code)) {
            const key = sha256Short("inline-platform-v1", inlinePlugin, options.platform, id, code);
            let entry = readDiskCache(babelCacheDir, key, options.resetCache);
            if (!entry) {
              const result = await transformWithBabel(options, code, {
                filename: id,
                babelrc: false,
                configFile: false,
                sourceMaps: true,
                parserOpts: {
                  plugins: [
                    ...(/\.[cm]?tsx?$/.test(id) ? ["typescript"] : []),
                    ...(/\.[cm]?ts$/.test(id) ? [] : ["jsx"]),
                  ],
                },
                plugins: [[inlinePlugin, { platform: options.platform }]],
              });
              if (result?.code == null) throw new Error(`vite-native: replacing Platform in ${id} returned nothing`);
              entry = { code: result.code, map: (result.map as SourceMapInput | null) ?? null };
              writeDiskCache(babelCacheDir, key, entry);
            }
            code = entry.code;
            map = entry.map ?? null;
          }
          const edits = cachedAnalysis(
            options,
            `platform-${options.inlinePlatform}-${options.platform}`,
            code,
            id,
            () => findPlatformConstants(code, id, options.platform, options.root, options.inlinePlatform),
          );
          if (edits.length === 0 && code === rawCode) return null;
          return toTransformResult(applyReplacements(code, edits), map);
        },
      },
    });
  }

  return plugins;
}
