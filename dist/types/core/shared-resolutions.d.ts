type Resolution = string | {
    id: string;
} | null | undefined;
/**
 * Reuses resolved imports within one build. Two files share an answer when they ask for the same target in the same way
 * and nothing between them could change it, such as a nested `node_modules`.
 */
export declare class SharedResolutions {
    private readonly answers;
    private readonly scopes;
    /** Undefined when the answer must not be shared. */
    key(source: string, importer: string | undefined, kind: string | undefined): string | undefined;
    get(key: string, importer: string): NonNullable<Resolution> | undefined;
    set(key: string, importer: string, answer: Resolution): void;
    /** The nearest folder that can influence how imports resolve, or null if that depends on the file itself. */
    private scopeOf;
}
export {};
