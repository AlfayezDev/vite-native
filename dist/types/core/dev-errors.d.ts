import type { SymbolicateOutputFrame, SymbolicateResponse } from "../types/protocol.js";
export type CompileErrorInfo = {
    /** Worded so LogBox shows a "Syntax Error" screen with a code frame instead of a JS exception. */
    message: string;
    filename?: string;
    line?: number;
    column?: number;
};
/** The code around the first frame outside of packages, or the first frame if there is none, as Metro picks it. */
export declare function codeFrameOf(stack: readonly SymbolicateOutputFrame[]): SymbolicateResponse["codeFrame"];
export declare function describeCompileError(error: unknown): CompileErrorInfo;
