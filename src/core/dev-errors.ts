import { readFileSync } from "node:fs";

export type CompileErrorInfo = {
  /** Worded so LogBox shows a "Syntax Error" screen with a code frame instead of a JS exception. */
  message: string;
  filename?: string;
  line?: number;
  column?: number;
};

type ErrorLocation = { file?: string; line?: number; column?: number; lineText?: string };

/** esbuild and Rolldown put details in `errors[]`. */
type BundlerError = {
  message?: string;
  text?: string;
  id?: string;
  loc?: ErrorLocation;
  location?: ErrorLocation | null;
  errors?: readonly BundlerError[];
};

function codeFrame(source: string, line: number, column: number): string {
  const lines = source.split("\n");
  const first = Math.max(1, line - 2);
  const last = Math.min(lines.length, line + 3);
  const width = String(last).length;
  const out: string[] = [];
  for (let n = first; n <= last; n++) {
    out.push(`${n === line ? ">" : " "} ${String(n).padStart(width)} | ${lines[n - 1]}`);
    if (n === line) out.push(`  ${" ".repeat(width)} | ${" ".repeat(column)}^`);
  }
  return out.join("\n");
}

export function describeCompileError(error: unknown): CompileErrorInfo {
  const err = error as BundlerError;
  // Babel's own text is `<file>: <message> (<line>:<column>)` and a code frame.
  const babel = /^(.+?): .* \((\d+):(\d+)\)\n\n/.exec(err.message ?? "");
  if (babel) {
    const [, filename, line, column] = babel;
    return { message: `SyntaxError: ${err.message}`, filename, line: Number(line), column: Number(column) };
  }
  const detail = err.errors?.[0] ?? err;
  const loc = detail.location ?? detail.loc;
  const filename = loc?.file ?? detail.id;
  if (!filename || !loc?.line) return { message: err.message ?? String(error), filename };

  const { line, column = 0 } = loc;
  const text = (detail.text ?? detail.message ?? "").split("\n")[0]?.trim();
  let source: string | undefined;
  try {
    source = readFileSync(filename, "utf8");
  } catch {
    /* virtual module */
  }
  const isOriginalLine = loc.lineText === undefined || source?.split("\n")[line - 1] === loc.lineText;
  if (source === undefined || !isOriginalLine) return { message: err.message ?? String(error), filename };
  return {
    message: `SyntaxError: ${filename}: ${text} (${line}:${column})\n\n${codeFrame(source, line, column)}`,
    filename,
    line,
    column,
  };
}
