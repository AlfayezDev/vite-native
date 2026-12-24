import { createRequire } from "node:module";
import { join } from "node:path";
import type { SourceMapInput } from "@jridgewell/remapping";
import type { Plugin } from "vite";
import { toTransformResult } from "../types/rolldown.ts";
import type { ResolvedNativeOptions } from "./adapter.ts";
import { cachedAnalysis } from "./analysis-cache.ts";
import {
  type CachedTransform,
  composeMaps,
  createBabelPluginResolver,
  readDiskCache,
  sha256Short,
  writeDiskCache,
} from "./babel.ts";
import { transformWithBabel } from "./babel-pool.ts";
import { analyzeClassFields } from "./class-fields.ts";
import { loadOxc, lowerAsyncGeneratorsOxc, needsLoopBlockScoping, stripTypeScriptFast } from "./oxc.ts";
import { applyReplacements } from "./replacements.ts";
import { findReactNativeImports, reactNativeSymbolsKey } from "./rn-imports.ts";

export { needsLoopBlockScoping };

const selfRequire = createRequire(import.meta.url);

const FLOW_CODE_RE =
  /@flow\b|\b(?:import|export)\s+type\b|\bopaque\s+type\b|\bexport\s+(?:interface|enum)\s+[A-Z]\w*\b|\bcomponent\s+[A-Z]\w*\s*\(|\(\s*[A-Za-z_$][\w$]*\s*\??\s*:\s*[A-Za-z_$?{[]/;
const FLOW_LINE_DECL_RE =
  /^[ \t]*(?:(?:import|export)\s+type\b|(?:export\s+)?opaque\s+type\b|export\s+(?:interface|enum)\s+[A-Z]\w*\b|(?:export\s+(?:default\s+)?)?component\s+[A-Z]\w*\s*\()/m;
const FLOW_PARAM_ANN_RE = /\(\s*[A-Za-z_$][\w$]*\s*\??\s*:\s*[A-Za-z_$?{[]/;
const TYPESCRIPT_FILE_RE = /\.[cm]?tsx?$/;
const CLASS_BODY_RE = /\bclass\b[^;]*?\{/;
const CODEGEN_CALL_RE = /\bcodegenNativeComponent\s*(?:<[\s\S]{0,120}?>)?\s*\(/;
const ASYNC_GENERATOR_RE = /\basync\s+function\s*\*|\bfor\s+await\b|\basync\s*\*\s*[A-Za-z0-9_$[]/;
const STATIC_BLOCK_RE = /\bstatic\s*\{/;
const HERMES_COMPAT_PREFILTER_RE =
  /\basync\s+function\s*\*|\bfor\s+await\b|\basync\s*\*\s*[A-Za-z0-9_$[]|\bstatic\s*\{|\b(?:for|while|do)\b/;

export function isFlowFile(id: string, code: string, projectRoot?: string): boolean {
  const normalized = id.replaceAll("\\", "/");
  if (!/\.[cm]?jsx?$/.test(normalized)) return false;
  if (/@flow\b/.test(code.slice(0, 2048))) return true;
  if (normalized.includes("/node_modules/react-native/") || normalized.includes("/node_modules/@react-native/")) {
    return /\b(?:import|export)\s+type\b|\bopaque\s+type\b|\bcomponent\s+[A-Z]\w*\s*\(/.test(code);
  }
  if (FLOW_LINE_DECL_RE.test(code)) return true;
  // Catch third-party RN `.js` files that omit `@flow` but still contain stray Flow parameter annotations:
  // verify with fast Rust Oxc parse so valid JS (`fn({ a: B })`) never invokes Babel.
  if (FLOW_PARAM_ANN_RE.test(code)) {
    const oxc = loadOxc(projectRoot);
    if (oxc) {
      try {
        return oxc.parseSync(id, code, { lang: "jsx", sourceType: "unambiguous" }).errors.length > 0;
      } catch {
        return true;
      }
    }
  }
  return false;
}

function resolveFlowPlugins(tryResolve: (name: string) => string | undefined): unknown[] {
  const plugins: unknown[] = [];
  const flowParser = tryResolve("flow-parser/babel-plugin");
  if (flowParser) {
    plugins.push([flowParser, { parseLangTypes: "flow", reactRuntimeTarget: "19" }]);
  } else {
    const hermesSyntax = tryResolve("babel-plugin-syntax-hermes-parser");
    if (hermesSyntax) plugins.push(hermesSyntax);
  }
  const flowEnums = tryResolve("babel-plugin-transform-flow-enums");
  if (flowEnums) plugins.push(flowEnums);
  plugins.push(
    tryResolve("@babel/plugin-transform-flow-strip-types") ??
      selfRequire.resolve("@babel/plugin-transform-flow-strip-types"),
  );
  return plugins;
}

export type TransformStats = {
  flowFiles: number;
  flowCacheHits: number;
  rnImportRewrites: number;
  asyncGenFiles: number;
  blockScopingFiles: number;
  blockScopingCacheHits: number;
  staticBlockFiles: number;
};

export function createNativeTransformPlugins(options: ResolvedNativeOptions): {
  plugins: Plugin[];
  stats: TransformStats;
} {
  const flowCacheDir = join(options.cacheDir, "flow");
  const codegenCacheDir = join(options.cacheDir, "codegen");
  const hermesCompatCacheDir = join(options.cacheDir, "hermes-compat");
  const stats: TransformStats = {
    flowFiles: 0,
    flowCacheHits: 0,
    rnImportRewrites: 0,
    asyncGenFiles: 0,
    blockScopingFiles: 0,
    blockScopingCacheHits: 0,
    staticBlockFiles: 0,
  };

  const strippedOutputById = new Map<string, string>();
  const isAlreadyStripped = (id: string, code: string): boolean => strippedOutputById.get(id) === code;
  const markStripped = (id: string, code: string): void => {
    strippedOutputById.set(id, code);
  };

  const tryResolveBabelPlugin = createBabelPluginResolver(options.root);
  const flowPlugins = resolveFlowPlugins(tryResolveBabelPlugin);
  const resolveBabelPlugin = (name: string): string => {
    const found = tryResolveBabelPlugin(name);
    if (!found) throw new Error(`vite-native: required Babel plugin ${name} not found`);
    return found;
  };
  const asyncGenPlugin = resolveBabelPlugin("@babel/plugin-transform-async-generator-functions");
  const blockScopingPlugin = resolveBabelPlugin("@babel/plugin-transform-block-scoping");
  const classStaticBlockPlugin = tryResolveBabelPlugin("@babel/plugin-transform-class-static-block");
  const rnCodegenPlugin = tryResolveBabelPlugin("@react-native/babel-plugin-codegen");
  const tsBabelPlugin = tryResolveBabelPlugin("@babel/plugin-transform-typescript");

  const stripTsIfNeeded = (id: string, code: string): { code: string; map?: SourceMapInput } => {
    if (!/\.tsx?$/.test(id) || isAlreadyStripped(id, code)) return { code };
    const stripped = stripTypeScriptFast(id, code, options.root);
    markStripped(id, stripped.code);
    return stripped;
  };

  // 1. Selective React Native Fabric ViewConfig codegen (`codegenNativeComponent(...)`).
  const codegenPlugin: Plugin | null = rnCodegenPlugin
    ? {
        name: "vite-native:transform-codegen",
        enforce: "pre",
        transform: {
          filter: {
            id: { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/, /codegenNativeComponent\./] },
            code: { include: /\bcodegenNativeComponent\b/ },
          },
          async handler(rawCode, rawId) {
            const id = rawId.split("?")[0] ?? rawId;
            if (!CODEGEN_CALL_RE.test(rawCode)) return null;
            const isTs = /\.tsx?$/.test(id);
            const key = sha256Short("codegen-v2", rnCodegenPlugin, id, rawCode);
            const hit = readDiskCache(codegenCacheDir, key, options.resetCache);
            if (hit) {
              markStripped(id, hit.code);
              return toTransformResult(hit.code, hit.map, "jsx");
            }
            const plugins: unknown[] = isTs
              ? [
                  rnCodegenPlugin,
                  ...(tsBabelPlugin ? [[tsBabelPlugin, { isTSX: id.endsWith(".tsx"), allowNamespaces: true }]] : []),
                ]
              : [rnCodegenPlugin, ...flowPlugins];
            const result = await transformWithBabel(options, rawCode, {
              filename: id,
              babelrc: false,
              configFile: false,
              sourceMaps: true,
              ...(isTs ? { parserOpts: { plugins: ["typescript", "jsx"] } } : {}),
              plugins,
            });
            if (result?.code == null) throw new Error(`vite-native: RN codegen returned null output for ${id}`);
            const entry: CachedTransform = { code: result.code, map: (result.map as SourceMapInput | null) ?? null };
            writeDiskCache(codegenCacheDir, key, entry);
            markStripped(id, entry.code);
            return toTransformResult(entry.code, entry.map, "jsx");
          },
        },
      }
    : null;

  // 2. Selective Flow stripping for `react-native`, `@react-native/*`, and Flow-typed RN npm packages.
  const flowPlugin: Plugin = {
    name: "vite-native:transform-flow",
    enforce: "pre",
    transform: {
      filter: {
        id: { include: /\.[cm]?jsx?$/, exclude: [/^\0/] },
        code: { include: FLOW_CODE_RE },
      },
      async handler(rawCode, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        if (!isFlowFile(id, rawCode, options.root)) return null;
        stats.flowFiles++;
        const key = sha256Short("flow-v1", id, rawCode);
        const hit = readDiskCache(flowCacheDir, key, options.resetCache);
        if (hit) {
          stats.flowCacheHits++;
          return toTransformResult(hit.code, hit.map, "jsx");
        }
        const result = await transformWithBabel(options, rawCode, {
          filename: id,
          babelrc: false,
          configFile: false,
          sourceMaps: true,
          // Used for files without `@flow`, which the Flow parser plugins leave to Babel.
          parserOpts: { plugins: ["jsx", "flow"] },
          plugins: flowPlugins,
        });
        if (result?.code == null) throw new Error(`vite-native: Flow stripping returned null output for ${id}`);
        const entry: CachedTransform = { code: result.code, map: (result.map as SourceMapInput | null) ?? null };
        writeDiskCache(flowCacheDir, key, entry);
        return toTransformResult(entry.code, entry.map, "jsx");
      },
    },
  };

  // 3. Class fields, before Rolldown compiles them the way `tsconfig.json` asks for.
  const classFieldsPlugin: Plugin = {
    name: "vite-native:transform-class-fields",
    transform: {
      filter: {
        id: { include: /\.[cm]?[jt]sx?(?:\?|$)/, exclude: [/^\0/] },
        code: { include: CLASS_BODY_RE },
      },
      handler(rawCode, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        const { hasClass, edits } = cachedAnalysis(options, "class-fields", rawCode, id, () =>
          analyzeClassFields(rawCode, id, options.root),
        );
        const code = edits.length > 0 ? applyReplacements(rawCode, edits) : rawCode;
        if (hasClass && TYPESCRIPT_FILE_RE.test(id)) {
          const stripped = stripTypeScriptFast(id, code, options.root);
          markStripped(id, stripped.code);
          return toTransformResult(stripped.code, stripped.map ?? null, "jsx");
        }
        return edits.length > 0 ? { code, map: null } : null;
      },
    },
  };

  // 4. Framework adapter transforms (React Fast Refresh, Expo Router, Worklets/Reanimated, React Compiler, etc.).
  const adapterPlugins = options.adapter.transformPlugins?.(options) ?? [];

  // 5. Optional `react-native` barrel import tree-shaker (default ON in prod, OFF in dev).
  const symbolsKey = options.treeShakeReactNativeImports ? reactNativeSymbolsKey(options.root) : "";
  const rnImportsPlugin: Plugin | null = options.treeShakeReactNativeImports
    ? {
        name: "vite-native:transform-rn-imports",
        transform: {
          filter: {
            id: { exclude: [/^\0/, /\.json$/, /[\\/]node_modules[\\/]react-native[\\/]/] },
            code: { include: /['"]react-native['"]/ },
          },
          handler(rawCode, rawId) {
            const id = rawId.split("?")[0] ?? rawId;
            const edits = cachedAnalysis(options, `rn-imports-${symbolsKey}`, rawCode, id, () =>
              findReactNativeImports(rawCode, id, options.root),
            );
            if (edits.length === 0) return null;
            stats.rnImportRewrites++;
            return { code: applyReplacements(rawCode, edits), map: null };
          },
        },
      }
    : null;

  // 6. Selective Hermes compatibility pass (async generators, loop block-scoping, class static blocks).
  const hermesCompatPlugin: Plugin = {
    name: "vite-native:transform-hermes-compat",
    transform: {
      filter: {
        id: { exclude: [/^\0/, /\.json$/, /\.css$/] },
        code: { include: HERMES_COMPAT_PREFILTER_RE },
      },
      async handler(rawCode, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        const doAsyncGen = ASYNC_GENERATOR_RE.test(rawCode);
        const doStaticBlock = Boolean(classStaticBlockPlugin && STATIC_BLOCK_RE.test(rawCode));
        const doBlockScoping = cachedAnalysis(options, "loop-scoping", rawCode, id, () =>
          needsLoopBlockScoping(rawCode, id, options.root),
        );
        if (!doAsyncGen && !doBlockScoping && !doStaticBlock) return null;

        const alreadyStripped = isAlreadyStripped(id, rawCode) ? "1" : "0";
        const mode = `${doAsyncGen ? "ag" : ""}${doBlockScoping ? "bs" : ""}${doStaticBlock ? "sb" : ""}`;
        const key = sha256Short("hermes-compat-v2", mode, alreadyStripped, id, rawCode);
        const hit = readDiskCache(hermesCompatCacheDir, key, options.resetCache);
        if (hit) {
          if (doAsyncGen) stats.asyncGenFiles++;
          if (doBlockScoping) {
            stats.blockScopingFiles++;
            stats.blockScopingCacheHits++;
          }
          if (doStaticBlock) stats.staticBlockFiles++;
          markStripped(id, hit.code);
          return toTransformResult(hit.code, hit.map);
        }

        // Fast Rust Oxc pass for files that only need ES2018 async-generator lowering.
        if (doAsyncGen && !doBlockScoping && !doStaticBlock) {
          const oxcOut = lowerAsyncGeneratorsOxc(id, rawCode, options.root);
          if (oxcOut) {
            stats.asyncGenFiles++;
            markStripped(id, oxcOut.code);
            const entry: CachedTransform = { code: oxcOut.code, map: oxcOut.map };
            writeDiskCache(hermesCompatCacheDir, key, entry);
            return toTransformResult(entry.code, entry.map);
          }
        }

        const maps: (SourceMapInput | null | undefined)[] = [];
        const tsStep = stripTsIfNeeded(id, rawCode);
        if (tsStep.map) maps.push(tsStep.map);
        const code = tsStep.code;
        if (!code.trim()) return toTransformResult(code, composeMaps(maps));

        const runAsyncGen = ASYNC_GENERATOR_RE.test(code);
        const runBlockScoping = doBlockScoping && needsLoopBlockScoping(code, id, options.root);
        const runStaticBlock = Boolean(classStaticBlockPlugin && STATIC_BLOCK_RE.test(code));
        if (!runAsyncGen && !runBlockScoping && !runStaticBlock) {
          return maps.length > 0 ? toTransformResult(code, composeMaps(maps)) : null;
        }
        if (runAsyncGen) stats.asyncGenFiles++;
        if (runBlockScoping) stats.blockScopingFiles++;
        if (runStaticBlock) stats.staticBlockFiles++;

        const plugins: unknown[] = [];
        if (runAsyncGen) plugins.push(asyncGenPlugin);
        if (runBlockScoping) plugins.push(blockScopingPlugin);
        if (runStaticBlock && classStaticBlockPlugin) plugins.push([classStaticBlockPlugin, { loose: true }]);

        const result = await transformWithBabel(options, code, {
          filename: id,
          babelrc: false,
          configFile: false,
          compact: true,
          sourceMaps: true,
          parserOpts: { plugins: ["jsx", "typescript"] },
          plugins,
        });
        if (result?.code == null) throw new Error(`vite-native: Hermes compat transform returned null for ${id}`);
        maps.push((result.map as SourceMapInput | null) ?? null);
        const composed = composeMaps(maps);
        const entry: CachedTransform = { code: result.code, map: composed };
        writeDiskCache(hermesCompatCacheDir, key, entry);
        markStripped(id, entry.code);
        return toTransformResult(entry.code, entry.map);
      },
    },
  };

  // 7. Cleanup for `react-native-quick-crypto/src/index.ts` mixing ESM `export` with trailing `module.exports`.
  const quickCryptoCompatPlugin: Plugin = {
    name: "vite-native:quick-crypto-esm-fix",
    enforce: "pre",
    transform: {
      filter: {
        id: { include: /react-native-quick-crypto[\\/]src[\\/]index\.ts$/ },
        code: { include: /module\.exports/ },
      },
      handler(rawCode) {
        const cleaned = rawCode.replace(/\/\/ Additional exports for CommonJS compatibility[\s\S]*$/m, "");
        return cleaned === rawCode ? null : toTransformResult(cleaned, null);
      },
    },
  };

  // 8. Native CSS fallback when no styling plugin handles `.css` imports.
  const cssPlugin: Plugin = {
    name: "vite-native:css-fallback",
    transform: {
      filter: {
        id: { include: /\.css$/, exclude: [/^\0/] },
      },
      handler(_code, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        if (options.css === "error") {
          throw new Error(`vite-native: unhandled CSS import in native bundle: ${id}`);
        }
        return toTransformResult("export default {};\n", null, "js");
      },
    },
  };

  const plugins: Plugin[] = [
    ...(codegenPlugin ? [codegenPlugin] : []),
    flowPlugin,
    quickCryptoCompatPlugin,
    classFieldsPlugin,
    ...adapterPlugins,
    ...(rnImportsPlugin ? [rnImportsPlugin] : []),
    hermesCompatPlugin,
    cssPlugin,
  ];
  return { plugins, stats };
}
