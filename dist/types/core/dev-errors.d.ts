export type CompileErrorInfo = {
    /** Worded so LogBox shows a "Syntax Error" screen with a code frame instead of a JS exception. */
    message: string;
    filename?: string;
    line?: number;
    column?: number;
};
export declare function describeCompileError(error: unknown): CompileErrorInfo;
