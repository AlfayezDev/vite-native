import type { Replacement } from "./replacements.js";
export type ClassFieldAnalysis = {
    hasClass: boolean;
    hasDecorators: boolean;
    edits: Replacement[];
};
/**
 * Class fields as React Native's Babel preset compiles them. It removes a field without a value, such as `id;` or
 * `id: string;`, from every file: kept, it would reset what a parent class has already set.
 */
export declare function analyzeClassFields(code: string, id: string, projectRoot?: string): ClassFieldAnalysis;
