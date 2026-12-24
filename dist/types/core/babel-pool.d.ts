import type { ResolvedNativeOptions } from "./adapter.js";
import { type BabelFileResult, type BabelTransformOptions } from "./babel.js";
export type BabelRequest = {
    projectRoot: string;
    code: string;
    options: BabelTransformOptions;
    /** Workers keep the environment they started with, and Babel plugins read these two. */
    env: {
        NODE_ENV?: string;
        BABEL_ENV?: string;
    };
};
export type BabelResponse = {
    result: BabelFileResult | null;
} | {
    error: {
        message: string;
        stack?: string;
        code?: unknown;
        loc?: unknown;
    };
};
/** Leaves a core for the bundler. More than four save almost no time on a 16-core PC, and each takes about 300 MB. */
export declare const defaultMaxWorkers: () => number;
/** Runs Babel in worker threads when many files need it, as in a first build, where it takes most of the time. */
export declare function transformWithBabel(options: ResolvedNativeOptions, code: string, babelOptions: BabelTransformOptions): Promise<BabelFileResult | null>;
