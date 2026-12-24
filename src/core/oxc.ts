import { createRequire } from "node:module";
import { join } from "node:path";
import { parse as babelParse, type ParserPlugin } from "@babel/parser";
import type { SourceMapInput } from "@jridgewell/remapping";
import { transformSync as esbuildTransformSync } from "esbuild";

export type AstNode = {
  type: string;
  start?: number | null;
  end?: number | null;
  loc?: { start: { line: number; column: number } } | null;
  [key: string]: unknown;
};

type OxcParseResult = {
  program: AstNode;
  module: {
    hasModuleSyntax: boolean;
    staticImports: readonly { moduleRequest: { value: string } }[];
    staticExports: readonly {
      start: number;
      end: number;
      entries: readonly {
        exportName: { kind: "Name" | "Default" | "None"; name: string | null; start: number | null };
        importName: { kind: "Name" | "All" | "AllButDefault" | "None" };
        moduleRequest: { value: string } | null;
        isType: boolean;
      }[];
    }[];
    dynamicImports: readonly { moduleRequest: { start: number; end: number } }[];
  };
  errors: readonly { message: string }[];
};

type OxcTransformResult = {
  code: string;
  map?: SourceMapInput | null;
  errors: readonly { message: string }[];
};

export type OxcResolver = {
  sync(directory: string, request: string): { path?: string; error?: string };
  clearCache(): void;
};

type OxcExperimentalApi = {
  ResolverFactory: new (options: {
    extensions: string[];
    mainFields: string[];
    aliasFields: string[][];
    conditionNames: string[];
  }) => OxcResolver;
  parseSync: (
    filename: string,
    sourceText: string,
    options?: { lang?: "js" | "jsx" | "ts" | "tsx"; sourceType?: "module" | "script" | "unambiguous" },
  ) => OxcParseResult;
  transformSync: (
    filename: string,
    sourceText: string,
    options: {
      lang?: "js" | "jsx" | "ts" | "tsx";
      target?: string | string[];
      sourcemap?: boolean;
      /** Metro does not read it, and an old `target` in it changes how class fields behave. */
      tsconfig: false;
      jsx?:
        | "preserve"
        | {
            runtime?: "classic" | "automatic";
            development?: boolean;
            refresh?: boolean | Record<string, unknown>;
            importSource?: string;
          };
    },
  ) => OxcTransformResult;
  minifySync: (
    filename: string,
    sourceText: string,
    options: { compress: { target: string }; mangle: boolean; sourcemap: boolean; inputMap: object },
  ) => OxcTransformResult;
};

let cachedOxc: OxcExperimentalApi | null | undefined;

function tryLoadOxcFrom(anchor: string): OxcExperimentalApi | null {
  try {
    const mod = createRequire(anchor)("rolldown/experimental") as Partial<OxcExperimentalApi>;
    if (typeof mod.parseSync === "function" && typeof mod.transformSync === "function") {
      return mod as OxcExperimentalApi;
    }
  } catch {
    /* try next anchor */
  }
  return null;
}

export function loadOxc(projectRoot?: string): OxcExperimentalApi | null {
  if (cachedOxc !== undefined) return cachedOxc;
  if (projectRoot) {
    const pkgAnchor = join(projectRoot, "package.json");
    const direct = tryLoadOxcFrom(pkgAnchor);
    if (direct) {
      cachedOxc = direct;
      return direct;
    }
    try {
      const vitePkg = createRequire(pkgAnchor).resolve("vite/package.json");
      const fromVite = tryLoadOxcFrom(vitePkg);
      if (fromVite) {
        cachedOxc = fromVite;
        return fromVite;
      }
    } catch {
      /* try self */
    }
  }
  const fromSelf = tryLoadOxcFrom(import.meta.url);
  if (fromSelf) {
    cachedOxc = fromSelf;
    return fromSelf;
  }
  try {
    const vitePkg = createRequire(import.meta.url).resolve("vite/package.json");
    const fromSelfVite = tryLoadOxcFrom(vitePkg);
    if (fromSelfVite) {
      cachedOxc = fromSelfVite;
      return fromSelfVite;
    }
  } catch {
    /* no rolldown */
  }
  cachedOxc = null;
  return null;
}

export function inferOxcLang(filename: string): "js" | "jsx" | "ts" | "tsx" {
  const clean = (filename.split("?")[0] ?? filename).toLowerCase();
  if (clean.endsWith(".tsx")) return "tsx";
  if (clean.endsWith(".ts") || clean.endsWith(".mts") || clean.endsWith(".cts")) return "ts";
  return "jsx";
}

export type ParseAstOptions = {
  lang?: "js" | "jsx" | "ts" | "tsx";
  sourceType?: "module" | "script" | "unambiguous";
  allowReturnOutsideFunction?: boolean;
  strict?: boolean;
  projectRoot?: string;
};

export type ParsedAst = { program: AstNode; engine: "oxc" | "babel" };

export function parseAstSync(code: string, filename: string, opts: ParseAstOptions & { strict: true }): ParsedAst;
export function parseAstSync(code: string, filename: string, opts?: ParseAstOptions): ParsedAst | null;
export function parseAstSync(code: string, filename: string, opts: ParseAstOptions = {}): ParsedAst | null {
  const lang = opts.lang ?? inferOxcLang(filename);
  const sourceType = opts.sourceType ?? "module";
  const oxc = loadOxc(opts.projectRoot);
  if (oxc) {
    try {
      const res = oxc.parseSync(filename, code, { lang, sourceType });
      if (res.errors.length === 0) return { program: res.program, engine: "oxc" };
    } catch {
      /* fall back to Babel parser */
    }
  }

  const isTs = lang === "ts" || lang === "tsx";
  const plugins: ParserPlugin[] = [
    ...(isTs ? (["typescript"] as const) : []),
    ...(lang === "jsx" || lang === "tsx" ? (["jsx"] as const) : []),
    "decorators-legacy",
    "importAttributes",
  ];
  try {
    const parsed = babelParse(code, {
      sourceType,
      allowReturnOutsideFunction: opts.allowReturnOutsideFunction,
      plugins,
    }) as unknown as { program: AstNode };
    return { program: parsed.program, engine: "babel" };
  } catch (error) {
    if (opts.strict) throw error;
    return null;
  }
}

const SKIP_WALK_KEYS = new Set([
  "type",
  "start",
  "end",
  "loc",
  "range",
  "raw",
  "extra",
  "comments",
  "tokens",
  "leadingComments",
  "trailingComments",
  "innerComments",
]);

const TYPE_ANNOTATION_KEYS = new Set(["typeAnnotation", "returnType", "typeParameters", "typeArguments"]);

const TS_EXPR_WRAPPERS = new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSTypeAssertion",
  "TSInstantiationExpression",
]);

const MAX_AST_WALK_STEPS = 2_000_000;

function pushAstChildren(node: AstNode, skipTypes: boolean, push: (child: AstNode) => void): void {
  const keys = Object.keys(node);
  for (let k = keys.length - 1; k >= 0; k--) {
    const key = keys[k];
    if (key === undefined || SKIP_WALK_KEYS.has(key) || (skipTypes && TYPE_ANNOTATION_KEYS.has(key))) continue;
    const val = node[key];
    if (!val || typeof val !== "object") continue;
    if (Array.isArray(val)) {
      for (let i = val.length - 1; i >= 0; i--) {
        const item = val[i];
        if (item && typeof item === "object" && typeof (item as AstNode).type === "string") {
          push(item as AstNode);
        }
      }
    } else if (typeof (val as AstNode).type === "string") {
      push(val as AstNode);
    }
  }
}

export function walkAst(root: AstNode, visit: (node: AstNode) => boolean | void): void {
  const stack: AstNode[] = [root];
  for (let steps = 0, node = stack.pop(); node && steps < MAX_AST_WALK_STEPS; steps++, node = stack.pop()) {
    if (visit(node) === false) continue;
    pushAstChildren(node, false, (child) => stack.push(child));
  }
}

export function readStringLiteral(node: AstNode | null | undefined): string | null {
  if (!node) return null;
  if ((node.type === "StringLiteral" || node.type === "Literal") && typeof node.value === "string") {
    return node.value;
  }
  return null;
}

export function readNumericLiteral(node: AstNode | null | undefined): number | null {
  if (!node) return null;
  if ((node.type === "NumericLiteral" || node.type === "Literal") && typeof node.value === "number") {
    return node.value;
  }
  return null;
}

export function isObjectPropertyNode(node: AstNode | null | undefined): boolean {
  if (!node) return false;
  return node.type === "ObjectProperty" || (node.type === "Property" && node.kind === "init");
}

export function readKeyName(node: AstNode | null | undefined): string | null {
  if (!node) return null;
  if (node.type === "Identifier" && typeof node.name === "string") return node.name;
  return readStringLiteral(node);
}

export function offsetToLineCol(source: string, offset: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, source.length));
  let line = 1;
  let lastNl = -1;
  for (let i = 0; i < clamped; i++) {
    if (source.charCodeAt(i) === 10) {
      line++;
      lastNl = i;
    }
  }
  return { line, column: clamped - lastNl - 1 };
}

export function stripTypeScriptFast(
  id: string,
  code: string,
  projectRoot?: string,
): { code: string; map?: Exclude<SourceMapInput, null> } {
  const isTsx = id.endsWith(".tsx");
  const oxc = loadOxc(projectRoot);
  if (oxc) {
    try {
      const res = oxc.transformSync(id, code, {
        lang: isTsx ? "tsx" : "ts",
        jsx: "preserve",
        target: "es2022",
        sourcemap: true,
        tsconfig: false,
      });
      if (res.errors.length === 0) return { code: res.code, map: res.map ?? undefined };
    } catch {
      /* fall back to esbuild */
    }
  }
  const stripped = esbuildTransformSync(code, {
    loader: isTsx ? "tsx" : "ts",
    jsx: "preserve",
    target: "es2022",
    sourcemap: "external",
    sourcefile: id,
  });
  return { code: stripped.code, map: stripped.map };
}

/**
 * Transforms TS/JSX + optional React Fast Refresh (`$RefreshReg$` / `$RefreshSig$`) in one Rust Oxc pass.
 * Returns `null` when Oxc is unavailable or reports parse/transform errors.
 */
export function transformReactFastRefreshOxc(
  id: string,
  code: string,
  options: { dev: boolean; refresh: boolean; projectRoot?: string },
): { code: string; map: SourceMapInput | null } | null {
  const oxc = loadOxc(options.projectRoot);
  if (!oxc) return null;
  try {
    const res = oxc.transformSync(id, code, {
      lang: inferOxcLang(id),
      target: "es2022",
      sourcemap: true,
      tsconfig: false,
      jsx: {
        runtime: "automatic",
        development: options.dev,
        refresh: options.refresh,
      },
    });
    if (res.errors.length === 0) {
      return { code: res.code, map: res.map ?? null };
    }
  } catch {
    /* caller falls back */
  }
  return null;
}

export function lowerAsyncGeneratorsOxc(
  id: string,
  code: string,
  projectRoot?: string,
): { code: string; map: SourceMapInput | null } | null {
  const oxc = loadOxc(projectRoot);
  if (!oxc) return null;
  try {
    const res = oxc.transformSync(id, code, {
      lang: inferOxcLang(id),
      jsx: "preserve",
      target: "es2017",
      sourcemap: true,
      tsconfig: false,
    });
    if (res.errors.length === 0) return { code: res.code, map: res.map ?? null };
  } catch {
    /* fall back to Babel */
  }
  return null;
}

const LOOP_NODES = new Set(["ForStatement", "ForInStatement", "ForOfStatement", "WhileStatement", "DoWhileStatement"]);

export const FUNCTION_NODES: ReadonlySet<string> = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "ObjectMethod",
  "ClassMethod",
]);

function collectPatternNames(pattern: AstNode | null | undefined, out: Set<string>): void {
  if (!pattern) return;
  const stack: AstNode[] = [pattern];
  for (let steps = 0, cur = stack.pop(); cur && steps < 4096; steps++, cur = stack.pop()) {
    if (cur.type === "Identifier" && typeof cur.name === "string") {
      out.add(cur.name);
    } else if (cur.type === "AssignmentPattern" && cur.left && typeof cur.left === "object") {
      stack.push(cur.left as AstNode);
    } else if (cur.type === "RestElement" && cur.argument && typeof cur.argument === "object") {
      stack.push(cur.argument as AstNode);
    } else if (cur.type === "ArrayPattern" && Array.isArray(cur.elements)) {
      for (const el of cur.elements) {
        if (el && typeof el === "object") stack.push(el as AstNode);
      }
    } else if (cur.type === "ObjectPattern" && Array.isArray(cur.properties)) {
      for (const prop of cur.properties) {
        if (!prop || typeof prop !== "object") continue;
        const p = prop as AstNode;
        if (p.type === "RestElement" && p.argument) stack.push(p.argument as AstNode);
        else if (p.value && typeof p.value === "object") stack.push(p.value as AstNode);
      }
    }
  }
}

function collectLoopLexicalNames(loop: AstNode): Set<string> {
  const names = new Set<string>();
  const addDecl = (decl: AstNode | null | undefined) => {
    if (!decl || decl.type !== "VariableDeclaration" || decl.kind === "var") return;
    if (!Array.isArray(decl.declarations)) return;
    for (const d of decl.declarations) {
      if (d && typeof d === "object") collectPatternNames((d as AstNode).id as AstNode | undefined, names);
    }
  };
  if (loop.type === "ForStatement") addDecl(loop.init as AstNode | undefined);
  else if (loop.type === "ForInStatement" || loop.type === "ForOfStatement") addDecl(loop.left as AstNode | undefined);

  const body = loop.body as AstNode | undefined;
  if (body) {
    walkAst(body, (node) => {
      if (FUNCTION_NODES.has(node.type) || node.type === "StaticBlock") return false;
      if (node.type === "VariableDeclaration" && node.kind !== "var") addDecl(node);
      else if (node.type === "CatchClause" && node.param && typeof node.param === "object") {
        collectPatternNames(node.param as AstNode, names);
      }
      return undefined;
    });
  }
  return names;
}

function closureCapturesAny(fnNode: AstNode, targets: ReadonlySet<string>): boolean {
  const shadowed = new Set<string>();
  const params = Array.isArray(fnNode.params) ? (fnNode.params as AstNode[]) : [];
  for (const param of params) {
    if (param && typeof param === "object") {
      if (param.type === "AssignmentPattern" && param.right && typeof param.right === "object") {
        if (subtreeReferencesAny(param.right as AstNode, targets, shadowed)) return true;
      }
      collectPatternNames(param, shadowed);
    }
  }
  const body = fnNode.body as AstNode | undefined;
  if (!body) return false;
  return subtreeReferencesAny(body, targets, shadowed);
}

function pushPatternExpressions(
  pattern: AstNode,
  shadowed: ReadonlySet<string>,
  out: Array<{ node: AstNode; shadowed: ReadonlySet<string> }>,
): void {
  const work: AstNode[] = [pattern];
  for (let steps = 0; work.length > 0 && steps < 4096; steps++) {
    const cur = work.pop()!;
    if (cur.type === "AssignmentPattern") {
      if (cur.right && typeof cur.right === "object") out.push({ node: cur.right as AstNode, shadowed });
      if (cur.left && typeof cur.left === "object") work.push(cur.left as AstNode);
    } else if (cur.type === "ArrayPattern" && Array.isArray(cur.elements)) {
      for (const el of cur.elements) if (el && typeof el === "object") work.push(el as AstNode);
    } else if (cur.type === "ObjectPattern" && Array.isArray(cur.properties)) {
      for (const prop of cur.properties) {
        if (!prop || typeof prop !== "object") continue;
        const p = prop as AstNode;
        if (p.computed && p.key && typeof p.key === "object") out.push({ node: p.key as AstNode, shadowed });
        if (p.value && typeof p.value === "object") work.push(p.value as AstNode);
      }
    }
  }
}

function subtreeReferencesAny(
  root: AstNode,
  targets: ReadonlySet<string>,
  initialShadowed: ReadonlySet<string>,
): boolean {
  type Frame = { node: AstNode; shadowed: ReadonlySet<string> };
  const stack: Frame[] = [{ node: root, shadowed: initialShadowed }];
  for (let steps = 0, frame = stack.pop(); frame && steps < MAX_AST_WALK_STEPS; steps++, frame = stack.pop()) {
    const { node, shadowed } = frame;
    const t = node.type;
    if (t.startsWith("TS") && !TS_EXPR_WRAPPERS.has(t)) continue;
    if (t === "Identifier") {
      const name = node.name as string;
      if (name === "eval") return true;
      if (targets.has(name) && !shadowed.has(name)) return true;
      continue;
    }
    if (t === "MemberExpression") {
      if (node.object && typeof node.object === "object") stack.push({ node: node.object as AstNode, shadowed });
      if (node.computed && node.property && typeof node.property === "object") {
        stack.push({ node: node.property as AstNode, shadowed });
      }
      continue;
    }
    if (
      t === "Property" ||
      t === "ObjectProperty" ||
      t === "MethodDefinition" ||
      t === "PropertyDefinition" ||
      t === "ClassProperty"
    ) {
      if (node.computed && node.key && typeof node.key === "object")
        stack.push({ node: node.key as AstNode, shadowed });
      if (node.value && typeof node.value === "object") stack.push({ node: node.value as AstNode, shadowed });
      continue;
    }
    if (t === "VariableDeclarator") {
      if (node.init && typeof node.init === "object") stack.push({ node: node.init as AstNode, shadowed });
      if (node.id && typeof node.id === "object" && (node.id as AstNode).type !== "Identifier") {
        pushPatternExpressions(node.id as AstNode, shadowed, stack);
      }
      continue;
    }
    if (t === "BreakStatement" || t === "ContinueStatement") continue;
    if (t === "LabeledStatement") {
      if (node.body && typeof node.body === "object") stack.push({ node: node.body as AstNode, shadowed });
      continue;
    }
    if (FUNCTION_NODES.has(t)) {
      const innerShadowed = new Set(shadowed);
      if (node.computed && node.key && typeof node.key === "object")
        stack.push({ node: node.key as AstNode, shadowed });
      const params = Array.isArray(node.params) ? (node.params as AstNode[]) : [];
      for (const p of params) {
        if (!p || typeof p !== "object") continue;
        if (p.type === "AssignmentPattern" && p.right && typeof p.right === "object") {
          stack.push({ node: p.right as AstNode, shadowed: new Set(innerShadowed) });
        }
        collectPatternNames(p, innerShadowed);
      }
      if (node.body && typeof node.body === "object")
        stack.push({ node: node.body as AstNode, shadowed: innerShadowed });
      continue;
    }
    if (TS_EXPR_WRAPPERS.has(t)) {
      if (node.expression && typeof node.expression === "object")
        stack.push({ node: node.expression as AstNode, shadowed });
      continue;
    }
    pushAstChildren(node, true, (child) => stack.push({ node: child, shadowed }));
  }
  return false;
}

const FAST_LOOP_RE = /\b(?:for|while|do)\b/;
const FAST_LEXICAL_RE = /\b(?:let|const|using)\b/;
const FAST_CLOSURE_RE =
  /=>|\bfunction\b|\bclass\b|\b(?:get|set)\s+[\w$[\]]+\s*\(|[{,]\s*(?:async\s+)?\*?\s*(?!if\b|for\b|while\b|switch\b|catch\b|with\b)(?:[\w$]+|\[[^\]]+\])\s*\([^)]*\)\s*\{/;

function hasCandidateLoopClosure(code: string): boolean {
  const len = code.length;
  const isIdent = (c: number) =>
    (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;
  const skipWsAndComments = (pos: number): number => {
    let p = pos;
    while (p < len) {
      const c = code.charCodeAt(p);
      if (c === 32 || c === 9 || c === 10 || c === 13) {
        p++;
        continue;
      }
      if (c === 47 && code.charCodeAt(p + 1) === 47) {
        p += 2;
        while (p < len && code.charCodeAt(p) !== 10) p++;
        continue;
      }
      if (c === 47 && code.charCodeAt(p + 1) === 42) {
        p += 2;
        while (p + 1 < len && !(code.charCodeAt(p) === 42 && code.charCodeAt(p + 1) === 47)) p++;
        p += 2;
        continue;
      }
      break;
    }
    return p;
  };
  let unclosedQuote = false;
  const skipString = (pos: number): number => {
    const q = code.charCodeAt(pos);
    let p = pos + 1;
    while (p < len) {
      const c = code.charCodeAt(p);
      if (c === 92) {
        p += 2;
        continue;
      }
      if (c === q) return p + 1;
      if (q !== 96 && (c === 10 || c === 13)) return pos + 1;
      p++;
    }
    unclosedQuote = true;
    return len;
  };
  const skipRegexIfStarts = (pos: number): number => {
    let back = pos - 1;
    while (back >= 0 && (code.charCodeAt(back) === 32 || code.charCodeAt(back) === 9)) back--;
    if (back >= 0) {
      const prev = code.charCodeAt(back);
      if (prev === 41 || prev === 93 || prev === 125) return -1;
      if (isIdent(prev)) {
        let start = back;
        while (start > 0 && isIdent(code.charCodeAt(start - 1))) start--;
        const word = code.slice(start, back + 1);
        if (
          word !== "return" &&
          word !== "case" &&
          word !== "throw" &&
          word !== "in" &&
          word !== "of" &&
          word !== "typeof" &&
          word !== "void" &&
          word !== "delete" &&
          word !== "yield" &&
          word !== "await" &&
          word !== "else" &&
          word !== "do" &&
          word !== "new"
        )
          return -1;
      }
    }
    let p = pos + 1;
    let inClass = false;
    while (p < len) {
      const c = code.charCodeAt(p);
      if (c === 10 || c === 13) return -1;
      if (c === 92) {
        p += 2;
        continue;
      }
      if (c === 91) inClass = true;
      else if (c === 93) inClass = false;
      else if (c === 47 && !inClass) return p + 1;
      p++;
    }
    return -1;
  };
  const skipSlash = (pos: number): number => {
    const next = code.charCodeAt(pos + 1);
    if (next === 47 || next === 42) return skipWsAndComments(pos);
    return skipRegexIfStarts(pos);
  };
  const skipBalanced = (pos: number, open: number, close: number): number => {
    let p = pos + 1;
    let depth = 1;
    while (p < len && depth > 0) {
      const c = code.charCodeAt(p);
      if (c === 34 || c === 39 || c === 96) {
        p = skipString(p);
        continue;
      }
      if (c === 47) {
        const end = skipSlash(p);
        if (end > p) {
          p = end;
          continue;
        }
      }
      if (c === open) depth++;
      else if (c === close) depth--;
      p++;
    }
    return p;
  };
  const scanLoopEnd = (bodyStart: number): number => {
    const p = skipWsAndComments(bodyStart);
    if (p >= len) return len;
    if (code.charCodeAt(p) === 123) return skipBalanced(p, 123, 125);
    let q = p;
    let paren = 0;
    let brace = 0;
    while (q < len) {
      const c = code.charCodeAt(q);
      if (c === 34 || c === 39 || c === 96) {
        q = skipString(q);
        continue;
      }
      if (c === 47) {
        const end = skipSlash(q);
        if (end > q) {
          q = end;
          continue;
        }
      }
      if (c === 40) paren++;
      else if (c === 41 && paren > 0) paren--;
      else if (c === 123) brace++;
      else if (c === 125) {
        if (brace > 0) brace--;
        else return q;
      } else if (c === 59 && paren === 0 && brace === 0) return q + 1;
      q++;
    }
    return len;
  };

  let i = 0;
  while (i < len) {
    const c = code.charCodeAt(i);
    if (c === 34 || c === 39 || c === 96) {
      i = skipString(i);
      continue;
    }
    if (c === 47) {
      const end = skipSlash(i);
      if (end > i) {
        i = end;
        continue;
      }
    }
    const prev = i > 0 ? code.charCodeAt(i - 1) : 0;
    if (!isIdent(prev) && prev !== 46) {
      let kwLen = 0;
      let hasHeader = false;
      if (c === 102 && code.startsWith("for", i) && !isIdent(code.charCodeAt(i + 3))) {
        kwLen = 3;
        hasHeader = true;
      } else if (c === 119 && code.startsWith("while", i) && !isIdent(code.charCodeAt(i + 5))) {
        kwLen = 5;
        hasHeader = true;
      } else if (c === 100 && code.startsWith("do", i) && !isIdent(code.charCodeAt(i + 2))) {
        kwLen = 2;
      }
      if (kwLen > 0) {
        let p = skipWsAndComments(i + kwLen);
        if (kwLen === 3 && code.startsWith("await", p) && !isIdent(code.charCodeAt(p + 5))) {
          p = skipWsAndComments(p + 5);
        }
        let bodyStart = p;
        let headerSlice = "";
        if (hasHeader) {
          if (code.charCodeAt(p) !== 40) {
            i += kwLen;
            continue;
          }
          const headerEnd = skipBalanced(p, 40, 41);
          headerSlice = code.slice(p, headerEnd);
          bodyStart = headerEnd;
        }
        const bodyEnd = scanLoopEnd(bodyStart);
        const bodySlice = code.slice(bodyStart, bodyEnd);
        const hasLex =
          FAST_LEXICAL_RE.test(headerSlice) || FAST_LEXICAL_RE.test(bodySlice) || /\bcatch\s*\(/.test(bodySlice);
        const hasClos = FAST_CLOSURE_RE.test(headerSlice) || FAST_CLOSURE_RE.test(bodySlice);
        if (hasLex && hasClos) return true;
        i += kwLen;
        continue;
      }
    }
    i++;
  }
  return unclosedQuote;
}

export function needsLoopBlockScoping(code: string, filename = "module.js", projectRoot?: string): boolean {
  if (
    !FAST_LOOP_RE.test(code) ||
    (!FAST_LEXICAL_RE.test(code) && !/\bcatch\s*\(/.test(code)) ||
    !FAST_CLOSURE_RE.test(code)
  ) {
    return false;
  }
  if (!hasCandidateLoopClosure(code)) return false;
  const parsed = parseAstSync(code, filename, {
    sourceType: "unambiguous",
    allowReturnOutsideFunction: true,
    projectRoot,
  });
  if (!parsed) return true;

  type ScopeFrame = { node: AstNode; activeLoopVars: ReadonlySet<string> };
  const emptyVars: ReadonlySet<string> = new Set();
  const stack: ScopeFrame[] = [{ node: parsed.program, activeLoopVars: emptyVars }];

  for (let steps = 0, frame = stack.pop(); frame && steps < MAX_AST_WALK_STEPS; steps++, frame = stack.pop()) {
    const { node, activeLoopVars } = frame;
    const t = node.type;
    if (LOOP_NODES.has(t)) {
      const ownVars = collectLoopLexicalNames(node);
      let combined: ReadonlySet<string> = activeLoopVars;
      if (ownVars.size > 0) {
        if (activeLoopVars.size === 0) combined = ownVars;
        else {
          const merged = new Set(activeLoopVars);
          for (const v of ownVars) merged.add(v);
          combined = merged;
        }
      }
      for (const field of ["init", "left", "right", "test", "update", "body"]) {
        const child = node[field];
        if (child && typeof child === "object" && typeof (child as AstNode).type === "string") {
          stack.push({ node: child as AstNode, activeLoopVars: combined });
        }
      }
      continue;
    }
    if (FUNCTION_NODES.has(t)) {
      if (activeLoopVars.size > 0 && closureCapturesAny(node, activeLoopVars)) return true;
      if (node.body && typeof node.body === "object")
        stack.push({ node: node.body as AstNode, activeLoopVars: emptyVars });
      continue;
    }
    pushAstChildren(node, true, (child) => stack.push({ node: child, activeLoopVars }));
  }
  return false;
}
