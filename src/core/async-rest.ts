import { type AstNode, parseAstSync, walkAst } from "./oxc.ts";
import type { Replacement } from "./replacements.ts";

/**
 * Hermes V1 destructures the rest parameter of an async arrow function wrongly. As Expo's preset does, this turns
 * `async (a, ...[b]) => b` into `async ($0, ...$rest) => (async (a, [b]) => b)($0, $rest)`.
 */
export function findAsyncRestPatterns(code: string, id: string, projectRoot?: string): Replacement[] {
  const parsed = parseAstSync(code, id, { sourceType: "unambiguous", allowReturnOutsideFunction: true, projectRoot });
  const edits: Replacement[] = [];
  if (!parsed) return edits;
  walkAst(parsed.program, (node) => {
    if (node.type !== "ArrowFunctionExpression" || !node.async) return;
    const params = node.params as AstNode[];
    const rest = params.at(-1);
    if (rest?.type !== "RestElement") return;
    const pattern = rest.argument as AstNode;
    if (pattern.type !== "ObjectPattern" && pattern.type !== "ArrayPattern") return;

    const [start, end] = [node.start as number, node.end as number];
    const names = params.slice(0, -1).map((_, index) => `$${index}`);
    // Keeps the `length` of the function.
    const optional = params.findIndex((param) => param.type === "AssignmentPattern");
    const outer = names.map((name, index) => (index === optional ? `${name} = void 0` : name));
    edits.push(
      { start, end: start, text: `async (${[...outer, "...$rest"].join(", ")}) => (` },
      { start: rest.start as number, end: pattern.start as number, text: "" },
      { start: end, end, text: `)(${[...names, "$rest"].join(", ")})` },
    );
  });
  return edits;
}
