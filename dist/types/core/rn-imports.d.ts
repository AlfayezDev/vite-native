export type RnSymbolTarget = {
    readonly path: string;
    readonly exportKind: "default" | "namespace" | (string & {});
};
export declare const RN_SYMBOL_IMPORTS: Readonly<Record<string, RnSymbolTarget>>;
export declare function rewriteReactNativeImports(code: string, id: string, projectRoot?: string): string | null;
