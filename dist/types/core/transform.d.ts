import type { Plugin } from "vite";
import type { ResolvedNativeOptions } from "./adapter.js";
import { needsLoopBlockScoping } from "./oxc.js";
export { needsLoopBlockScoping };
export declare function isFlowFile(id: string, code: string, projectRoot?: string): boolean;
export type TransformStats = {
    flowFiles: number;
    flowCacheHits: number;
    rnImportRewrites: number;
    asyncGenFiles: number;
    blockScopingFiles: number;
    blockScopingCacheHits: number;
    staticBlockFiles: number;
};
export declare function createNativeTransformPlugins(options: ResolvedNativeOptions): {
    plugins: Plugin[];
    stats: TransformStats;
};
