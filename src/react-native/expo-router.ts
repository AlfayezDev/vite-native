import { createHash } from "node:crypto";
import { type Dirent, existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { NativePlatform, ResolvedNativeOptions } from "../core/adapter.ts";
import { type AstNode, parseAstSync, readStringLiteral, walkAst } from "../core/oxc.ts";
import { applyReplacements, type Replacement } from "../core/replacements.ts";

export const VIRTUAL_CONTEXT_PREFIX = "\0vite-native:context:";
export const VIRTUAL_CONTEXT_SPEC_PREFIX = "virtual:vite-native/context/";

export type ContextDescriptor = {
  id: string;
  dir: string;
  recursive: boolean;
  regExpSource: string;
  regExpFlags: string;
  mode: "sync" | "lazy";
  platform: NativePlatform;
};

/** Detects `expo-router` app root directory (`routerRoot` option -> `app.config` plugin -> `app/` -> `src/app/`). */
export function detectExpoRouterAppRoot(root: string, explicitRoot?: string): string | undefined {
  const absRoot = resolve(root);
  if (explicitRoot) {
    const dir = resolve(absRoot, explicitRoot);
    return existsSync(dir) ? dir : undefined;
  }
  try {
    const req = createRequire(join(absRoot, "package.json"));
    const { getConfig } = req("expo/config") as {
      getConfig: (r: string, opts?: Record<string, unknown>) => { exp?: { plugins?: unknown[] } };
    };
    const plugins = getConfig(absRoot, { skipSDKVersionRequirement: true }).exp?.plugins;
    if (Array.isArray(plugins)) {
      for (const entry of plugins) {
        if (Array.isArray(entry) && entry[0] === "expo-router" && entry[1] && typeof entry[1] === "object") {
          const configured = (entry[1] as { root?: unknown }).root;
          if (typeof configured === "string" && configured.length > 0) {
            const dir = resolve(absRoot, configured);
            if (existsSync(dir)) return dir;
          }
        }
      }
    }
  } catch {
    /* expo/config optional */
  }

  for (const candidate of ["app", "src/app"]) {
    const dir = join(absRoot, candidate);
    if (existsSync(dir)) return dir;
  }
  return undefined;
}

function readRegexArg(node: AstNode | undefined): { source: string; flags: string } | undefined {
  if (!node) return undefined;
  if (node.type === "RegExpLiteral" && typeof node.pattern === "string") {
    return { source: node.pattern, flags: typeof node.flags === "string" ? node.flags : "" };
  }
  if (node.type === "Literal" && node.regex && typeof node.regex === "object") {
    const r = node.regex as { pattern?: unknown; flags?: unknown };
    if (typeof r.pattern === "string") return { source: r.pattern, flags: typeof r.flags === "string" ? r.flags : "" };
  }
  return undefined;
}

function readBooleanArg(node: AstNode | undefined): boolean | undefined {
  if (!node) return undefined;
  if ((node.type === "BooleanLiteral" || node.type === "Literal") && typeof node.value === "boolean") {
    return node.value;
  }
  return undefined;
}

function isProcessEnvMember(node: AstNode | undefined): string | null {
  if (!node || node.type !== "MemberExpression") return null;
  const obj = node.object as AstNode | undefined;
  if (!obj || obj.type !== "MemberExpression") return null;
  const rootObj = obj.object as AstNode | undefined;
  const envProp = obj.property as AstNode | undefined;
  if (
    !rootObj ||
    rootObj.type !== "Identifier" ||
    rootObj.name !== "process" ||
    !envProp ||
    envProp.type !== "Identifier" ||
    envProp.name !== "env"
  ) {
    return null;
  }
  const prop = node.property as AstNode | undefined;
  if (!prop) return null;
  if (!node.computed && prop.type === "Identifier" && typeof prop.name === "string") return prop.name;
  if (node.computed) return readStringLiteral(prop);
  return null;
}

/**
 * Rewrites `process.env.EXPO_ROUTER_APP_ROOT`, `process.env.EXPO_ROUTER_IMPORT_MODE`, and static
 * `require.context(...)` calls in one AST pass without Babel.
 */
export function transformExpoRouterAndRequireContext(
  code: string,
  filename: string,
  options: ResolvedNativeOptions,
  routerAppRoot: string | undefined,
  registry: Map<string, ContextDescriptor>,
): string | null {
  const hasRouterEnv = code.includes("EXPO_ROUTER_APP_ROOT") || code.includes("EXPO_ROUTER_IMPORT_MODE");
  const hasReqContext = code.includes("require.context");
  if (!hasRouterEnv && !hasReqContext) return null;

  const parsed = parseAstSync(code, filename, {
    sourceType: "unambiguous",
    allowReturnOutsideFunction: true,
    projectRoot: options.root,
  });
  if (!parsed) return null;

  const evalStringArg = (node: AstNode | undefined): string | null => {
    const lit = readStringLiteral(node);
    if (lit !== null) return lit;
    const envKey = isProcessEnvMember(node);
    if (envKey === "EXPO_ROUTER_APP_ROOT" && routerAppRoot) {
      return relative(dirname(filename), routerAppRoot).split(sep).join("/") || ".";
    }
    if (envKey === "EXPO_ROUTER_IMPORT_MODE") {
      return options.routerImportMode;
    }
    return null;
  };

  const replacements: Replacement[] = [];

  walkAst(parsed.program, (node) => {
    if (node.type === "CallExpression" && node.start != null && node.end != null) {
      const callee = node.callee as AstNode | undefined;
      if (
        callee?.type === "MemberExpression" &&
        !callee.computed &&
        (callee.object as AstNode | undefined)?.type === "Identifier" &&
        (callee.object as AstNode).name === "require" &&
        (callee.property as AstNode | undefined)?.type === "Identifier" &&
        (callee.property as AstNode).name === "context"
      ) {
        const args = Array.isArray(node.arguments) ? (node.arguments as AstNode[]) : [];
        const rawDir = evalStringArg(args[0]);
        if (rawDir !== null) {
          const recursive = readBooleanArg(args[1]) ?? true;
          const regex = readRegexArg(args[2]) ?? { source: "^\\./.*$", flags: "" };
          const rawMode = evalStringArg(args[3]);
          const mode: "sync" | "lazy" = rawMode === "lazy" ? "lazy" : "sync";
          const absDir = resolve(dirname(filename), rawDir);
          const hash = createHash("sha256")
            .update(`${absDir}\0${recursive}\0${regex.source}\0${regex.flags}\0${mode}\0${options.platform}`)
            .digest("hex")
            .slice(0, 16);
          const id = `${VIRTUAL_CONTEXT_PREFIX}${hash}`;
          const spec = `${VIRTUAL_CONTEXT_SPEC_PREFIX}${hash}`;
          registry.set(id, {
            id,
            dir: absDir,
            recursive,
            regExpSource: regex.source,
            regExpFlags: regex.flags,
            mode,
            platform: options.platform,
          });
          replacements.push({ start: node.start, end: node.end, text: `require(${JSON.stringify(spec)})` });
          return false;
        }
      }
    }

    if (node.type === "MemberExpression" && node.start != null && node.end != null) {
      const envKey = isProcessEnvMember(node);
      if (envKey === "EXPO_ROUTER_APP_ROOT" && routerAppRoot) {
        const rel = relative(dirname(filename), routerAppRoot).split(sep).join("/") || ".";
        replacements.push({ start: node.start, end: node.end, text: JSON.stringify(rel) });
        return false;
      }
      if (envKey === "EXPO_ROUTER_IMPORT_MODE") {
        replacements.push({ start: node.start, end: node.end, text: JSON.stringify(options.routerImportMode) });
        return false;
      }
    }
    return undefined;
  });

  if (replacements.length === 0) return null;
  return applyReplacements(code, replacements);
}

const OTHER_PLATFORM_RE: Record<NativePlatform, RegExp> = {
  android: /\.(?:ios|web)\.[^.]+$/i,
  ios: /\.(?:android|web)\.[^.]+$/i,
};

function scanContextFiles(desc: ContextDescriptor): Array<{ key: string; absPath: string }> {
  if (!existsSync(desc.dir)) return [];
  const regex = new RegExp(desc.regExpSource, desc.regExpFlags);
  const excludePlatform = OTHER_PLATFORM_RE[desc.platform];
  const found: Array<{ key: string; absPath: string }> = [];

  const walk = (dir: string) => {
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (desc.recursive) walk(full);
      } else if (entry.isFile()) {
        const rel = `./${relative(desc.dir, full).split(sep).join("/")}`;
        if (excludePlatform.test(rel)) continue;
        if (!regex.test(rel)) continue;
        found.push({ key: rel, absPath: full });
      }
    }
  };
  walk(desc.dir);
  return found;
}

/** Emits a Metro/Webpack-compatible `require.context` virtual module. */
export function generateContextModuleSource(desc: ContextDescriptor): string {
  const entries = scanContextFiles(desc);
  const mapEntries = entries
    .map(({ key, absPath }) => {
      const loader =
        desc.mode === "lazy"
          ? `() => Promise.resolve().then(() => require(${JSON.stringify(absPath)}))`
          : `() => require(${JSON.stringify(absPath)})`;
      return `  ${JSON.stringify(key)}: ${loader},`;
    })
    .join("\n");
  const keysList = JSON.stringify(entries.map((e) => e.key));
  const idMap = JSON.stringify(Object.fromEntries(entries.map((e) => [e.key, e.absPath])));

  return (
    `const __ctxMap = {\n${mapEntries}\n};\n` +
    `const __ctxIds = ${idMap};\n` +
    `function viteNativeContext(key) {\n` +
    `  const loader = __ctxMap[key];\n` +
    `  if (!loader) throw new Error("Cannot find module '" + key + "' in context ${desc.dir.replaceAll("\\", "/")}");\n` +
    `  return loader();\n` +
    `}\n` +
    `viteNativeContext.keys = function keys() { return ${keysList}.slice(); };\n` +
    `viteNativeContext.resolve = function resolve(key) {\n` +
    `  if (!(key in __ctxIds)) throw new Error("Cannot resolve module '" + key + "'");\n` +
    `  return __ctxIds[key];\n` +
    `};\n` +
    `viteNativeContext.id = ${JSON.stringify(desc.id)};\n` +
    `module.exports = viteNativeContext;\n`
  );
}

export function readExpoAppConfigSafe(root: string): Record<string, unknown> | undefined {
  try {
    const req = createRequire(join(resolve(root), "package.json"));
    const { getConfig } = req("expo/config") as {
      getConfig: (r: string, opts?: Record<string, unknown>) => { exp?: Record<string, unknown> };
    };
    return getConfig(resolve(root), { isPublicConfig: true, skipSDKVersionRequirement: true }).exp;
  } catch {
    const appJson = join(resolve(root), "app.json");
    if (existsSync(appJson)) {
      try {
        const parsed = JSON.parse(readFileSync(appJson, "utf8")) as { expo?: Record<string, unknown> };
        return parsed.expo ?? parsed;
      } catch {
        /* ignore */
      }
    }
    return undefined;
  }
}

const SERVER_EXPORTS = new Set(["loader", "generateMetadata"]);

/** Takes `loader` and `generateMetadata`, which only a server runs, out of a route. */
export function removeServerExports(code: string, id: string, projectRoot: string): string | null {
  const parsed = parseAstSync(code, id, { sourceType: "module", projectRoot });
  if (!parsed) return null;
  const edits = (parsed.program.body as AstNode[]).flatMap((node) => {
    const declaration = node.type === "ExportNamedDeclaration" ? (node.declaration as AstNode | null) : null;
    if (!declaration) return [];
    const declared = (declaration.declarations as AstNode[] | undefined) ?? [declaration];
    const isServerOnly = declared.every(({ id }) => SERVER_EXPORTS.has((id as { name?: string } | null)?.name ?? ""));
    return isServerOnly ? [{ start: node.start as number, end: node.end as number, text: "" }] : [];
  });
  return edits.length > 0 ? applyReplacements(code, edits) : null;
}
