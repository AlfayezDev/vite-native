import type { ResolvedNativeOptions } from "./adapter.js";
/** `inputs` lists everything besides the code that `analyze` depends on. */
export declare function cachedAnalysis<T>(options: ResolvedNativeOptions, inputs: string, code: string, id: string, analyze: () => T): T;
export declare function saveAnalysisCache(options: ResolvedNativeOptions): void;
