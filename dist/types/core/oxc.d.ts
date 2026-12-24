import type { SourceMapInput } from "@jridgewell/remapping";
export type AstNode = {
    type: string;
    start?: number | null;
    end?: number | null;
    loc?: {
        start: {
            line: number;
            column: number;
        };
    } | null;
    [key: string]: unknown;
};
type OxcParseResult = {
    program: AstNode;
    module: {
        hasModuleSyntax: boolean;
        staticImports: readonly {
            moduleRequest: {
                value: string;
            };
        }[];
        staticExports: readonly {
            start: number;
            end: number;
            entries: readonly {
                exportName: {
                    kind: "Name" | "Default" | "None";
                    name: string | null;
                    start: number | null;
                };
                importName: {
                    kind: "Name" | "All" | "AllButDefault" | "None";
                };
                moduleRequest: {
                    value: string;
                } | null;
                isType: boolean;
            }[];
        }[];
        dynamicImports: readonly {
            moduleRequest: {
                start: number;
                end: number;
            };
        }[];
    };
    errors: readonly {
        message: string;
    }[];
};
type OxcTransformResult = {
    code: string;
    map?: SourceMapInput | null;
    errors: readonly {
        message: string;
    }[];
};
export type OxcResolver = {
    sync(directory: string, request: string): {
        path?: string;
        error?: string;
    };
    clearCache(): void;
};
type OxcExperimentalApi = {
    ResolverFactory: new (options: {
        extensions: string[];
        mainFields: string[];
        aliasFields: string[][];
        conditionNames: string[];
    }) => OxcResolver;
    parseSync: (filename: string, sourceText: string, options?: {
        lang?: "js" | "jsx" | "ts" | "tsx";
        sourceType?: "module" | "script" | "unambiguous";
    }) => OxcParseResult;
    transformSync: (filename: string, sourceText: string, options: {
        lang?: "js" | "jsx" | "ts" | "tsx";
        target?: string | string[];
        sourcemap?: boolean;
        /** Metro does not read it, and an old `target` in it changes how class fields behave. */
        tsconfig: false;
        jsx?: "preserve" | {
            runtime?: "classic" | "automatic";
            development?: boolean;
            refresh?: boolean | Record<string, unknown>;
            importSource?: string;
        };
    }) => OxcTransformResult;
    minifySync: (filename: string, sourceText: string, options: {
        compress: {
            target: string;
        };
        mangle: boolean;
        sourcemap: boolean;
        inputMap: object;
    }) => OxcTransformResult;
};
export declare function loadOxc(projectRoot?: string): OxcExperimentalApi | null;
export declare function inferOxcLang(filename: string): "js" | "jsx" | "ts" | "tsx";
export type ParseAstOptions = {
    lang?: "js" | "jsx" | "ts" | "tsx";
    sourceType?: "module" | "script" | "unambiguous";
    allowReturnOutsideFunction?: boolean;
    strict?: boolean;
    projectRoot?: string;
};
export type ParsedAst = {
    program: AstNode;
    engine: "oxc" | "babel";
};
export declare function parseAstSync(code: string, filename: string, opts: ParseAstOptions & {
    strict: true;
}): ParsedAst;
export declare function parseAstSync(code: string, filename: string, opts?: ParseAstOptions): ParsedAst | null;
export declare function walkAst(root: AstNode, visit: (node: AstNode) => boolean | void): void;
export declare function readStringLiteral(node: AstNode | null | undefined): string | null;
export declare function readNumericLiteral(node: AstNode | null | undefined): number | null;
export declare function isObjectPropertyNode(node: AstNode | null | undefined): boolean;
export declare function readKeyName(node: AstNode | null | undefined): string | null;
export declare function offsetToLineCol(source: string, offset: number): {
    line: number;
    column: number;
};
export declare function stripTypeScriptFast(id: string, code: string, projectRoot?: string): {
    code: string;
    map?: Exclude<SourceMapInput, null>;
};
/**
 * Transforms TS/JSX + optional React Fast Refresh (`$RefreshReg$` / `$RefreshSig$`) in one Rust Oxc pass.
 * Returns `null` when Oxc is unavailable or reports parse/transform errors.
 */
export declare function transformReactFastRefreshOxc(id: string, code: string, options: {
    dev: boolean;
    refresh: boolean;
    projectRoot?: string;
}): {
    code: string;
    map: SourceMapInput | null;
} | null;
export declare function lowerAsyncGeneratorsOxc(id: string, code: string, projectRoot?: string): {
    code: string;
    map: SourceMapInput | null;
} | null;
export declare const FUNCTION_NODES: ReadonlySet<string>;
export declare function needsLoopBlockScoping(code: string, filename?: string, projectRoot?: string): boolean;
export {};
