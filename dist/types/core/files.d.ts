import type { ResolvedNativeOptions } from "./adapter.js";
export declare const realOr: (path: string) => string;
/** The app's folder as the disk spells it: on Windows, `cd myapp` opens `MyApp`, and two spellings load a file twice. */
export declare const appRoot: (root?: string) => string;
/** Vite writes `C:/app/a.ts` on Windows, and Node `C:\\app\\a.ts`. */
export declare const slashed: (path: string) => string;
export declare const isFile: (p: string) => boolean;
/** Every extension in the order Metro tries them: all variants of `.ts`, then all of the next one. */
export declare function platformExtensions({ platform, sourceExtensions, adapter, }: Pick<ResolvedNativeOptions, "platform" | "sourceExtensions" | "adapter">): readonly string[];
type DirEntryKind = "file" | "link" | "other";
export type DirCache = Map<string, Map<string, DirEntryKind> | null>;
export declare function isFileExactCase(filePath: string, dirCache?: DirCache): boolean;
export declare function resolveWithPlatformExtensions(basePath: string, extensions: readonly string[], importer?: string, dirCache?: DirCache, realPathOf?: (p: string) => string): string | undefined;
export {};
