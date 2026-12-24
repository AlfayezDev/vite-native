import type { ResolvedNativeOptions } from "./adapter.ts";
import { loadOxc } from "./oxc.ts";

const DIRECTIVE_RE = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/|(["'])(?!use strict)[^\n"']*\1;?)*(["'])use strict\2/;

function parseModule(code: string, id: string, projectRoot?: string) {
  const oxc = loadOxc(projectRoot);
  if (!oxc) return undefined;
  const lang = /\.[cm]?ts$/.test(id) ? "ts" : "tsx";
  const result = oxc.parseSync(id, code, { lang, sourceType: "unambiguous" });
  if (result.errors.length === 0) return result.module;
  return oxc.parseSync(id, code, { lang: "jsx", sourceType: "unambiguous" }).module;
}

/** Whether Metro runs this module in strict mode: those that ask for it, and with Expo's Babel preset all ES modules. */
export function isStrictModule(
  code: string,
  id: string,
  { root, strictModules }: Pick<ResolvedNativeOptions, "root" | "strictModules">,
): boolean {
  if (DIRECTIVE_RE.test(code)) return true;
  if (!strictModules || !/\b(?:import|export)\b/.test(code)) return false;
  return parseModule(code, id, root)?.hasModuleSyntax ?? /^\s*(?:import|export)\b/m.test(code);
}

/** What a module imports. Its other dependencies come from `require`, which gets other files from some packages. */
export function findImports(code: string, id: string, projectRoot?: string): ReadonlySet<string> {
  const found = new Set<string>();
  if (!/\b(?:import|export)\b/.test(code)) return found;
  const module = parseModule(code, id, projectRoot);
  for (const { moduleRequest } of module?.staticImports ?? []) found.add(moduleRequest.value);
  for (const { entries } of module?.staticExports ?? []) {
    for (const { moduleRequest } of entries) if (moduleRequest) found.add(moduleRequest.value);
  }
  for (const { moduleRequest } of module?.dynamicImports ?? []) {
    found.add(code.slice(moduleRequest.start + 1, moduleRequest.end - 1));
  }
  return found;
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const DIGITS = new Uint8Array(128);
for (let i = 0; i < BASE64.length; i++) DIGITS[BASE64.charCodeAt(i)] = i;
const COMMA = 44;
const SEMICOLON = 59;

function encodeVlq(value: number): string {
  let rest = value < 0 ? (-value << 1) | 1 : value << 1;
  let out = "";
  do {
    const digit = rest & 31;
    rest >>>= 5;
    out += BASE64[rest > 0 ? digit | 32 : digit];
  } while (rest > 0);
  return out;
}

/** Calls `onLine` before each line with the running source, line, column and name, which segments store as changes. */
function scanMappings(mappings: string, onLine: (start: number, state: readonly number[]) => void): readonly number[] {
  const state = [0, 0, 0, 0];
  let field = 0;
  let value = 0;
  let shift = 0;
  onLine(0, state);
  for (let i = 0; i < mappings.length; i++) {
    const char = mappings.charCodeAt(i);
    if (char === SEMICOLON) {
      field = 0;
      onLine(i + 1, state);
    } else if (char === COMMA) {
      field = 0;
    } else {
      const digit = DIGITS[char]!;
      value |= (digit & 31) << shift;
      if (digit & 32) {
        shift += 5;
      } else {
        if (field > 0) state[field - 1]! += value & 1 ? -(value >>> 1) : value >>> 1;
        field++;
        value = 0;
        shift = 0;
      }
    }
  }
  return state;
}

/** Adds to the fields of the first segment that has them all. Later segments build on it. */
function shiftFirstSegment(text: string, changes: ReadonlyMap<number, number>): string | undefined {
  const needed = Math.max(...changes.keys());
  for (const { 0: segment, index } of text.matchAll(/[^,;]+/g)) {
    const fields = segment.match(/[g-z0-9+/]*[A-Za-f]/g)!;
    if (fields.length <= needed) continue;
    for (const [field, change] of changes) {
      let value = 0;
      for (let i = 0; i < fields[field]!.length; i++) value |= (DIGITS[fields[field]!.charCodeAt(i)]! & 31) << (5 * i);
      fields[field] = encodeVlq((value & 1 ? -(value >>> 1) : value >>> 1) + change);
    }
    return text.slice(0, index) + fields.join("") + text.slice(index + segment.length);
  }
  return undefined;
}

export type LineBlock = { from: number; to: number };

/** Reorders whole lines of a source map. `null` is a new line that comes from no source. */
export function moveMappings(mappings: string, order: readonly (LineBlock | null)[]): string {
  const edges = new Set(order.flatMap((block) => (block ? [block.from, block.to] : [])));
  const at = new Map<number, { start: number; state: number[] }>();
  let line = 0;
  const last = scanMappings(mappings, (start, state) => {
    if (edges.has(line)) at.set(line, { start, state: [...state] });
    line++;
  });
  const written = [0, 0, 0, 0];
  const out = order.map((block) => {
    const begin = block && at.get(block.from);
    const end = block && at.get(block.to);
    if (!block || !begin) return ";".repeat(block ? block.to - block.from - 1 : 0);
    let text = mappings.slice(begin.start, end ? end.start - 1 : mappings.length);
    const after = end?.state ?? last;
    const change = (field: number) => begin.state[field]! - written[field]!;
    const moved = shiftFirstSegment(
      text,
      new Map([
        [1, change(0)],
        [2, change(1)],
        [3, change(2)],
      ]),
    );
    if (moved !== undefined) {
      text = moved;
      for (const field of [0, 1, 2]) written[field] = after[field]!;
    }
    const named = shiftFirstSegment(text, new Map([[4, change(3)]]));
    if (named !== undefined) {
      text = named;
      written[3] = after[3]!;
    }
    return text;
  });
  return out.join(";");
}

const WRAPPED_CJS_RE = /^\tvar [\w$]+ = (?:\/\* @__PURE__ \*\/ )?__commonJSMin\(/;
const SHARED_NAME_RE = /^\tvar ([\w$]+) = (?=(?:\/\* @__PURE__ \*\/ )?(?:__esmMin|__exportAll|__commonJSMin)\()/;

/**
 * Rolldown puts every module in one function, which can only be strict or not as a whole. Metro decides per module, so
 * this leaves files that never asked for strict mode in the outer function and moves the rest into a strict one.
 * ES modules share a scope, so they are all strict (`strictModules`), or none is.
 */
export function separateStrictModules(
  code: string,
  mappings: string,
  isStrict: ReadonlyMap<string, () => boolean>,
  strictModules: boolean,
): { code: string; mappings: string } {
  const lines = code.split("\n");
  const starts: { line: number; marker: string }[] = [];
  for (let i = 1; i < lines.length; i++) {
    const text = lines[i]!;
    if (text.startsWith("// ") && lines[i - 1] === "" && isStrict.has(text.slice(3))) {
      starts.push({ line: i, marker: text.slice(3) });
    }
  }
  const end = lines.lastIndexOf("})();");
  if (starts.length === 0 || end < 0) throw new Error("vite-native: could not find the modules in Rolldown's output");

  const helpers: LineBlock[] = [];
  const loose: LineBlock[] = [];
  const strict: LineBlock[] = [];
  starts.forEach(({ line, marker }, index) => {
    const block = { from: line, to: starts[index + 1]?.line ?? end };
    const isCommonJs = WRAPPED_CJS_RE.test(lines[line + 1] ?? "");
    if (marker.startsWith("\\0rolldown/")) helpers.push(block);
    else ((isCommonJs ? isStrict.get(marker)!() : strictModules) ? strict : loose).push(block);
  });

  // Rolldown passes `module.exports` as the top-level `this`. In Metro it is the global object, or nothing if strict.
  const helper = lines.findIndex((line) => line.startsWith("\tvar __commonJSMin = "));
  if (helper >= 0) lines[helper] = lines[helper]!.replace("mod, mod.exports)", "mod, globalThis)");
  for (const { from } of strict) {
    const self = WRAPPED_CJS_RE.test(lines[from + 1] ?? "") && /, (this\$\d+)\) => \{$/.exec(lines[from + 1]!)?.[1];
    if (self) lines[from + 1] += ` ${self} = void 0;`;
  }

  // Loose files reach strict modules through these names, so the outer function has to declare them.
  const used = new Set<string>();
  for (const { from, to } of loose) {
    for (let i = from; i < to; i++) {
      for (const [name] of lines[i]!.matchAll(/\b(?:require_|init_)[\w$]+|[\w$]+_exports\b(?:\$\d+)?/g)) used.add(name);
    }
  }
  const shared: string[] = [];
  for (const { from, to } of strict) {
    for (let i = from; i < to; i++) {
      const name = SHARED_NAME_RE.exec(lines[i]!)?.[1];
      if (!name || !used.has(name)) continue;
      shared.push(name);
      lines[i] = lines[i]!.replace("var ", "    ");
    }
  }

  const head = { from: 0, to: starts[0]!.line };
  const open = `${shared.length > 0 ? `var ${shared.join(", ")};` : ""}(function() { "use strict";`;
  const text = (block: LineBlock) => lines.slice(block.from, block.to).join("\n");
  const tail = { from: end, to: lines.length };
  // ES modules run right away, so what they use comes first.
  const inner = [open, ...strict, "})();"];
  const parts = [head, ...helpers, ...(strictModules ? [...loose, ...inner] : [...inner, ...loose]), tail];
  return {
    code: parts.map((part) => (typeof part === "string" ? part : text(part))).join("\n"),
    mappings: moveMappings(
      mappings,
      parts.map((part) => (typeof part === "string" ? null : part)),
    ),
  };
}
