import type { ModuleSyntax } from "./module-interop.js";
export type LineBlock = {
    from: number;
    to: number;
};
/** Reorders whole lines of a source map. `null` is a new line that comes from no source. */
export declare function moveMappings(mappings: string, order: readonly (LineBlock | null)[]): string;
/**
 * Rolldown puts every module in one function, which can only be strict or not as a whole. Metro decides per module, so
 * this leaves files that never asked for strict mode in the outer function and moves the rest into a strict one.
 * ES modules share a scope, so they are all strict (`strictModules`), or none is.
 */
export declare function separateStrictModules(code: string, mappings: string, syntaxOf: ReadonlyMap<string, () => Pick<ModuleSyntax, "isStrict">>, strictModules: boolean): {
    code: string;
    mappings: string;
};
