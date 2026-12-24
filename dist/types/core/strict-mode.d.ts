/** Whether Metro runs this module in strict mode: ES modules always are, other files only when they ask for it. */
export declare function isStrictModule(code: string, id: string, projectRoot?: string): boolean;
export type LineBlock = {
    from: number;
    to: number;
};
/** Reorders whole lines of a source map. `null` is a new line that comes from no source. */
export declare function moveMappings(mappings: string, order: readonly (LineBlock | null)[]): string;
/**
 * Rolldown puts every module in one function, which can only be strict or not as a whole. Metro decides per module, so
 * this leaves files that never asked for strict mode in the outer function and moves the rest into a strict one.
 */
export declare function separateStrictModules(code: string, mappings: string, isStrict: ReadonlyMap<string, () => boolean>): {
    code: string;
    mappings: string;
};
