import type { Replacement } from "./replacements.js";
/**
 * Hermes V1 destructures the rest parameter of an async arrow function wrongly. As Expo's preset does, this turns
 * `async (a, ...[b]) => b` into `async ($0, ...$rest) => (async (a, [b]) => b)($0, $rest)`.
 */
export declare function findAsyncRestPatterns(code: string, id: string, projectRoot?: string): Replacement[];
