import { type AstNode, parseAstSync, walkAst } from "./oxc.ts";
import type { Replacement } from "./replacements.ts";

const FIELD_TYPES = new Set(["PropertyDefinition", "ClassProperty"]);

/** `constructor(public id)` becomes `constructor(id) { this.id = id; }`, after a leading `super()` call. */
function rewriteParameterProperties(classNode: AstNode, code: string, edits: Replacement[]): void {
  const members = (classNode.body as AstNode).body as AstNode[];
  const method = members.find((member) => member.kind === "constructor" && (member.value as AstNode | null)?.body);
  const fn = method?.value as AstNode | undefined;
  const properties = ((fn?.params ?? []) as AstNode[]).filter((param) => param.type === "TSParameterProperty");
  if (!fn || properties.length === 0) return;

  const body = fn.body as AstNode;
  let insertAt = (body.start as number) + 1;
  if (classNode.superClass) {
    const superCall = (body.body as AstNode[]).find((statement) => {
      const call = statement.expression as AstNode | undefined;
      return call?.type === "CallExpression" && (call.callee as AstNode).type === "Super";
    });
    if (!superCall) return;
    insertAt = superCall.end as number;
  }
  let assignments = "";
  for (const property of properties) {
    const parameter = property.parameter as AstNode;
    const target = (parameter.type === "AssignmentPattern" ? parameter.left : parameter) as AstNode;
    if ((property.decorators as unknown[] | undefined)?.length) return;
    assignments += `this.${target.name as string} = ${target.name as string};`;
  }
  for (const property of properties) {
    edits.push({ start: property.start as number, end: (property.parameter as AstNode).start as number, text: "" });
  }
  edits.push({ start: insertAt, end: insertAt, text: `;${assignments}`.slice(code[insertAt - 1] === "{" ? 1 : 0) });
}

export type ClassFieldAnalysis = { hasClass: boolean; hasDecorators: boolean; edits: Replacement[] };

/**
 * Class fields as React Native's Babel preset compiles them. It removes a field without a value, such as `id;` or
 * `id: string;`, from every file: kept, it would reset what a parent class has already set.
 */
export function analyzeClassFields(code: string, id: string, projectRoot?: string): ClassFieldAnalysis {
  const parsed = parseAstSync(code, id, { sourceType: "unambiguous", allowReturnOutsideFunction: true, projectRoot });
  const result: ClassFieldAnalysis = { hasClass: false, hasDecorators: false, edits: [] };
  if (!parsed) return result;
  walkAst(parsed.program, (node) => {
    if (node.type === "ClassDeclaration" || node.type === "ClassExpression") {
      result.hasClass = true;
      if (parsed.engine === "oxc") rewriteParameterProperties(node, code, result.edits);
    }
    if ((node.decorators as unknown[] | undefined)?.length) result.hasDecorators = true;
    if (!FIELD_TYPES.has(node.type) || node.value || node.declare) return;
    if ((node.key as AstNode).type.startsWith("Private") || (node.decorators as unknown[] | undefined)?.length) return;
    // A semicolon keeps the lines around the field apart.
    result.edits.push({ start: node.start as number, end: node.end as number, text: ";" });
  });
  return result;
}
