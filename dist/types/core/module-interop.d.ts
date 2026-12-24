import type { Plugin } from "vite";
import type { ResolvedNativeOptions } from "./adapter.js";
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
/** What decides how Metro runs a module, and what others see of it. Expo's Babel preset and React Native's differ. */
export declare function readModuleSyntax(code: string, id: string, { root, babelPreset }: Pick<ResolvedNativeOptions, "root" | "babelPreset">): ModuleSyntax;
/** The functions that `applyMetroExports` calls, for the start of a development bundle. */
export declare const METRO_EXPORTS_RUNTIME = "\nglobalThis.__vn_interop = {\n  exportAll: function (target, all, writable) {\n    Object.keys(all).forEach(function (name) {\n      var set = writable && writable.indexOf(name) >= 0 ? function (value) {\n        Object.defineProperty(target, name, { value: value, writable: true, enumerable: true, configurable: true });\n      } : undefined;\n      Object.defineProperty(target, name, { get: all[name], set: set, enumerable: true, configurable: Boolean(set) });\n    });\n  },\n  toCommonJS: function (exports) {\n    return Object.defineProperty(exports, \"__esModule\", { value: true });\n  },\n  toESM: (mod) => { if (mod && mod.__esModule) return mod; var target = Object.create(Object(mod) === mod ? mod : Object.prototype); if (mod) Object.keys(mod).forEach((key) => key === \"default\" || Object.defineProperty(target, key, { get: () => mod[key], enumerable: true })); return Object.defineProperty(target, \"default\", { value: mod, enumerable: true }); },\n};\n";
/** Makes the `exports` of a module that esbuild turned into CommonJS look as they do in Metro. */
export declare function applyMetroExports(code: string, { names, writable }: ExportList): string;
/** `applyMetroExports` for a Rolldown bundle. `exportsOf` gets the comment that Rolldown writes above a module. */
export declare function applyMetroExportsToBundle(code: string, exportsOf: (marker: string) => Promise<ExportList | undefined>): Promise<string>;
/** Lets a file with `export` also assign `module.exports`, which replaces its exports in Metro. Rolldown ignores it. */
export declare function createMixedModulesPlugin(options: ResolvedNativeOptions): Plugin;
