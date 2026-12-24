import type { ResolvedNativeOptions } from "./adapter.js";
/** The main fields that may also hold a map from files to their replacements. */
export declare function aliasFields(options: ResolvedNativeOptions): string[][];
export type PackageAliasEntry = {
    dir: string;
    map: Record<string, string | false>;
};
export declare function lookupPackageAliasField(spec: string, importer: string | undefined, extensions: readonly string[], mainFields: readonly string[], cache: Map<string, PackageAliasEntry | null>): {
    kind: "empty";
} | {
    kind: "file";
    path: string;
} | {
    kind: "specifier";
    specifier: string;
} | undefined;
type Kind = "import" | "require";
/**
 * Picks the file of a package that Metro does, where Vite and Rolldown pick another:
 * - Vite's dev server treats every `require` as an `import`, and ignores `react-native` maps in `package.json`.
 * - Metro looks for a plain file when `exports` do not have the path. Before 0.88, also when a `package.json` is closer
 *   to it, and then maps did not apply to a file that `exports` named.
 */
export declare class PackageResolver {
    private readonly resolvers;
    private readonly manifests;
    private readonly maps;
    private readonly extensions;
    private readonly options;
    constructor(options: ResolvedNativeOptions);
    /** `answer` is only replaced when it is the ordinary one, and not that of a plugin or an alias. */
    correct<T extends {
        id: string;
    }>(answer: T | null, specifier: string, importer: string, kind: Kind): T | {
        id: string;
    } | null;
    /** What `resolve.extraNodeModules` has for a package that is not installed. */
    resolveExtra(specifier: string, kind: Kind): {
        id: string;
    } | null;
    clear(): void;
    private readManifest;
    private findPackage;
    private hasNestedManifest;
    private findPlainFile;
    private mapFile;
}
export {};
