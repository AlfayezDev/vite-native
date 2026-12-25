export declare function resolveFromAny(requires: readonly NodeRequire[], specifier: string): string | undefined;
export declare const resolveFromApp: (root: string, specifier: string) => string | undefined;
export declare const hasInstalledPackage: (root: string, name: string) => boolean;
/** Every chain starts at the app, and finds each package from the one before it. Strict pnpm hides them otherwise. */
export declare function requiresAlong(root: string, chains: readonly (readonly string[])[]): NodeRequire[];
export declare function resolveRolldown(specifier: string, projectRoot?: string): string;
