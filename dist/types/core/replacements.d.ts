export type Replacement = {
    start: number;
    end: number;
    text: string;
};
export declare const countLines: (text: string) => number;
/** Applies edits that don't overlap. Later lines keep their number, because the result is used without a source map. */
export declare function applyReplacements(code: string, replacements: readonly Replacement[]): string;
