import { isAbsolute } from "node:path";
import { transform as esbuildTransform } from "esbuild";
import type { Plugin } from "vite";
import type { ResolvedNativeOptions } from "./adapter.ts";
import { loadOxc } from "./oxc.ts";

export type ExportList = {
  /** In the order Metro adds them. */
  names: readonly string[];
  /** What `export * from` imports. */
  stars: readonly string[];
  functions: ReadonlySet<string>;
  /** Those that Metro makes plain properties, which code can replace. The others only have a getter. */
  writable: ReadonlySet<string>;
};

export type ModuleSyntax = {
  /** Whether Metro runs it in strict mode. */
  isStrict: boolean;
  /** Its other dependencies come from `require`, which gets other files from some packages. */
  imports: ReadonlySet<string>;
  exports: ExportList;
};

const DIRECTIVE_RE = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/|(["'])(?!use strict)[^\n"']*\1;?)*(["'])use strict\2/;
const FUNCTION_RE = /export\s+(?:async\s+)?function\b/y;
const NONE: ReadonlySet<never> = new Set();

function parseModule(code: string, id: string, projectRoot: string) {
  const oxc = loadOxc(projectRoot);
  if (!oxc) return undefined;
  const lang = /\.[cm]?ts$/.test(id) ? "ts" : "tsx";
  const result = oxc.parseSync(id, code, { lang, sourceType: "unambiguous" });
  if (result.errors.length === 0) return result.module;
  return oxc.parseSync(id, code, { lang: "jsx", sourceType: "unambiguous" }).module;
}

/** What decides how Metro runs a module, and what others see of it. Expo's Babel preset and React Native's differ. */
export function readModuleSyntax(
  code: string,
  id: string,
  { root, babelPreset }: Pick<ResolvedNativeOptions, "root" | "babelPreset">,
): ModuleSyntax {
  const hasDirective = DIRECTIVE_RE.test(code);
  const module = /\b(?:import|export)\b/.test(code) ? parseModule(code, id, root) : undefined;
  if (!module) {
    return {
      isStrict: hasDirective,
      imports: NONE,
      exports: { names: [], stars: [], functions: NONE, writable: NONE },
    };
  }

  const imports = new Set(module.staticImports.map(({ moduleRequest }) => moduleRequest.value));
  for (const { moduleRequest } of module.dynamicImports) {
    imports.add(code.slice(moduleRequest.start + 1, moduleRequest.end - 1));
  }

  const found: { name: string; at: number; isFirst: boolean }[] = [];
  const stars: string[] = [];
  const functions = new Set<string>();
  const local = new Set<string>();
  for (const { start, end, entries } of module.staticExports) {
    FUNCTION_RE.lastIndex = start;
    const isFunction = FUNCTION_RE.test(code);
    // For `import { a } from "b"; export { a };` this is the import.
    const isFrom = /^export\b[\s\S]*\}\s*from\b/.test(code.slice(start, end));
    for (const { exportName, importName, moduleRequest, isType } of entries) {
      if (moduleRequest) imports.add(moduleRequest.value);
      if (isType) continue;
      if (importName.kind === "AllButDefault") {
        stars.push(moduleRequest!.value);
        continue;
      }
      const isDefault = exportName.kind === "Default";
      const name = isDefault ? "default" : exportName.name!;
      if (isFunction) functions.add(name);
      if (!moduleRequest) local.add(name);
      found.push({ name, at: exportName.start ?? start, isFirst: isDefault || isFrom });
    }
  }
  const isExpo = babelPreset === "expo";
  // React Native's preset sorts them by name.
  const names = isExpo
    ? found.sort((a, b) => Number(b.isFirst) - Number(a.isFirst) || a.at - b.at).map(({ name }) => name)
    : found.map(({ name }) => name).sort();
  return {
    isStrict: hasDirective || (isExpo && module.hasModuleSyntax),
    imports,
    exports: { names, stars, functions, writable: isExpo ? functions : local },
  };
}

const COPY_PROPS_RE =
  /(for\s*\(\s*let\s+([A-Za-z_$][\w$]*)\s+of\s+__getOwnPropNames\(([A-Za-z_$][\w$]*)\)\)[\s\S]{0,300}?:\s*)\(\)\s*=>\s*\3\[\2\],/g;
const UNSAFE_COPY_PROPS_RE =
  /for\s*\(\s*let\s+[A-Za-z_$][\w$]*\s+of\s+__getOwnPropNames\([^)]+\)\)[\s\S]{0,300}?:\s*\(\)\s*=>/;

/**
 * As in Metro, importers share the `exports` of ES modules. Of other modules they get an object with a `default`, which
 * inherits from `module.exports` because named imports use it too, and may read what it only gets later.
 */
const TO_ESM = `(mod) => { if (mod && mod.__esModule) return mod; var target = Object.create(Object(mod) === mod ? mod : Object.prototype); if (mod) Object.keys(mod).forEach((key) => key === "default" || Object.defineProperty(target, key, { get: () => mod[key], enumerable: true })); return Object.defineProperty(target, "default", { value: mod, enumerable: true }); }`;

/** Puts in other versions of the helpers that esbuild or Rolldown writes, on as many lines as there were. */
function replaceHelpers(code: string, bundler: string, helpers: Readonly<Record<string, string>>): string {
  let patched = code.replace(COPY_PROPS_RE, "$1((__k) => () => $3[__k])($2),");
  if (UNSAFE_COPY_PROPS_RE.test(patched)) {
    throw new Error(`vite-native: failed to patch ${bundler} __copyProps for Hermes block-scoping safety`);
  }
  for (const [name, helper] of Object.entries(helpers)) {
    const start = patched.search(new RegExp(`^\\t*var ${name} = `, "m"));
    if (start < 0) continue;
    const indent = /\t*/.exec(patched.slice(start))![0];
    const length = patched.slice(start).search(new RegExp(`\\n(?=${indent}(?:var |//|__export\\()|\\n)`));
    const lines = patched.slice(start, start + length).split("\n").length;
    const replacement = `${indent}var ${name} = ${helper};${"\n".repeat(lines - 1)}`;
    patched = patched.slice(0, start) + replacement + patched.slice(start + length);
  }
  return patched;
}

/** Sorts the lines or items such as `name: () => local,`. */
function sortExports(items: readonly string[], names: readonly string[]): { name: string; getter: string }[] {
  const position = new Map(names.map((name, index) => [name, index]));
  const at = (name: string) => position.get(name) ?? names.length;
  return items
    .map((item) => {
      const [, quoted, plain, getter] = /^\s*(?:("(?:[^"\\]|\\.)*")|([^\s:]+)): (.*?),?\s*$/.exec(item)!;
      return { name: quoted ? (JSON.parse(quoted) as string) : plain!, getter: `${quoted ?? plain}: ${getter}` };
    })
    .sort((a, b) => at(a.name) - at(b.name));
}

/** The functions that `applyMetroExports` calls, for the start of a development bundle. */
export const METRO_EXPORTS_RUNTIME = `
globalThis.__vn_interop = {
  exportAll: function (target, all, writable) {
    Object.keys(all).forEach(function (name) {
      var set = writable && writable.indexOf(name) >= 0 ? function (value) {
        Object.defineProperty(target, name, { value: value, writable: true, enumerable: true, configurable: true });
      } : undefined;
      Object.defineProperty(target, name, { get: all[name], set: set, enumerable: true, configurable: Boolean(set) });
    });
  },
  toCommonJS: function (exports) {
    return Object.defineProperty(exports, "__esModule", { value: true });
  },
  toESM: ${TO_ESM},
};
`;

/** Makes the `exports` of a module that esbuild turned into CommonJS look as they do in Metro. */
export function applyMetroExports(code: string, { names, writable }: ExportList): string {
  const patched = replaceHelpers(code, "esbuild", {
    __export: "globalThis.__vn_interop.exportAll",
    __toCommonJS: "globalThis.__vn_interop.toCommonJS",
    __toESM: "globalThis.__vn_interop.toESM",
  });
  return patched.replace(/^(__export\([\w$]+, \{\n)([\s\S]*?)\n\}\);$/m, (_, start: string, items: string) => {
    const lines = sortExports(items.split("\n"), names).map(({ getter }) => `  ${getter}`);
    return `${start}${lines.join(",\n")}\n}${writable.size > 0 ? `, ${JSON.stringify([...writable])}` : ""});`;
  });
}

/** `applyMetroExports` for a Rolldown bundle. `exportsOf` gets the comment that Rolldown writes above a module. */
export async function applyMetroExportsToBundle(
  code: string,
  exportsOf: (marker: string) => Promise<ExportList | undefined>,
): Promise<string> {
  const patched = replaceHelpers(code, "Rolldown", {
    __exportAll: `(all) => { var target = {}; Object.keys(all).forEach((name) => Object.defineProperty(target, name, { get: all[name][0] || all[name], set: all[name][1], enumerable: true })); return "__esModule" in target ? target : Object.defineProperty(target, "__esModule", { value: true }); }`,
    __toCommonJS: "(mod) => mod",
    __requireESM: "(mod) => mod",
    __toESM: TO_ESM,
  });
  let result = "";
  let done = 0;
  for (const match of patched.matchAll(/__exportAll\(\{(\s)([\s\S]*?)\s+\}(?:, \d+)?\);/g)) {
    const [text, space, items] = match as unknown as [string, string, string];
    const above = patched.lastIndexOf("\n// ", match.index);
    const list = await exportsOf(patched.slice(above + 4, patched.indexOf("\n", above + 4)));
    if (!list) continue;
    const sorted = sortExports(items.split("\n"), list.names).map(({ name, getter }) => {
      // Importers use the variable itself, so replacing an export has to replace that.
      const [, before, local] = /^(.*: )\(\) => ([\w$]+)$/.exec(getter) ?? [];
      return local && list.functions.has(name) ? `${before}[() => ${local}, (_vn) => ${local} = _vn]` : getter;
    });
    const indent = /^\t*/.exec(items)![0];
    result += `${patched.slice(done, match.index)}__exportAll({${space}${indent}${sorted.join(`,\n${indent}`)}${text.slice(text.lastIndexOf(items) + items.length)}`;
    done = match.index + text.length;
  }
  return result + patched.slice(done);
}

/** Lets a file with `export` also assign `module.exports`, which replaces its exports in Metro. Rolldown ignores it. */
export function createMixedModulesPlugin(options: ResolvedNativeOptions): Plugin {
  const runtime = METRO_EXPORTS_RUNTIME.replace("globalThis.__vn_interop", "var __vn_interop").replace(
    /\s*\n\s*/g,
    " ",
  );
  return {
    name: "vite-native:mixed-modules",
    transform: {
      filter: { id: /\.[cm]?[jt]sx?$/, code: /\bmodule\.exports\b/ },
      async handler(rawCode, rawId) {
        const id = rawId.split("?")[0]!;
        const { exports, imports, isStrict } = readModuleSyntax(rawCode, id, options);
        if (exports.names.length + exports.stars.length === 0) return null;
        const { code, map } = await esbuildTransform(rawCode, {
          loader: /\.[cm]?ts$/.test(id) ? "ts" : "tsx",
          format: "cjs",
          target: "es2022",
          jsx: "automatic",
          sourcemap: "external",
          sourcefile: id,
          define: { this: isStrict ? "undefined" : "globalThis" },
        });
        const isOwn = /^module\.exports = __toCommonJS\(|^__reExport\(/;
        if (!code.split("\n").some((line) => line.includes("module.exports") && !isOwn.test(line))) return null;

        let result = applyMetroExports(code, exports).replaceAll("globalThis.__vn_interop", "__vn_interop");
        // Packages can have another file for `require` than for `import`.
        for (const source of imports) {
          const file = await this.resolve(source, id);
          if (file && isAbsolute(file.id)) {
            result = result.replaceAll(`require(${JSON.stringify(source)})`, `require(${JSON.stringify(file.id)})`);
          }
        }
        return { code: `${isStrict ? '"use strict"; ' : ""}${runtime}${result}`, map, moduleType: "js" };
      },
    },
  };
}
