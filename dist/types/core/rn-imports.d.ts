import { type Replacement } from "./replacements.js";
export type RnSymbolTarget = {
    readonly path: string;
    readonly exportKind: "default" | "namespace" | (string & {});
};
export declare const RN_SYMBOL_IMPORTS: Readonly<Record<string, RnSymbolTarget>>;
/** Changes when an installed React Native offers other subpaths. */
export declare function reactNativeSymbolsKey(projectRoot?: string): string;
export declare function rewriteReactNativeImports(code: string, id: string, projectRoot?: string): string | null;
export declare function findReactNativeImports(code: string, id: string, projectRoot?: string): Replacement[];
