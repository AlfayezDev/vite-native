import { existsSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { codeFrameColumns } from "@babel/code-frame";
import type { SymbolicateOutputFrame, SymbolicateResponse } from "../types/protocol.ts";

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

/** The code around the first frame outside of packages, or the first frame if there is none, as Metro picks it. */
export function codeFrameOf(stack: readonly SymbolicateOutputFrame[]): SymbolicateResponse["codeFrame"] {
  const isCollapsed = stack.every(({ collapse }) => collapse);
  for (const { file, lineNumber, column, collapse } of stack) {
    if ((collapse && !isCollapsed) || lineNumber === null || !file || !isAbsolute(file) || !existsSync(file)) continue;
    const start = { line: lineNumber, column: (column ?? 0) + 1 };
    return {
      content: codeFrameColumns(readFileSync(file, "utf8"), { start }, { forceColor: true }),
      location: { row: lineNumber, column: column ?? 0 },
      fileName: file,
    };
  }
  return null;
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
  const filename = loc?.file ?? (detail.id?.startsWith("\0") ? undefined : detail.id);
  const fullMessage = err.message ?? String(error);
  const named = !filename || fullMessage.includes(filename) ? fullMessage : `${filename}: ${fullMessage}`;
  if (!filename || !loc?.line) return { message: named, filename };

  const { line, column = 0 } = loc;
  let text = (detail.text ?? detail.message ?? "").split("\n")[0]!.trim();
  if (text.startsWith(filename)) text = text.slice(filename.length).replace(/^(?::\d+)*:?\s*/, "");
  let source: string | undefined;
  try {
    source = readFileSync(filename, "utf8");
  } catch {
    /* virtual module */
  }
  const isOriginalLine = loc.lineText === undefined || source?.split("\n")[line - 1] === loc.lineText;
  if (source === undefined || !isOriginalLine) return { message: named, filename };
  return {
    message: `SyntaxError: ${filename}: ${text} (${line}:${column})\n\n${codeFrameColumns(source, { start: { line, column: column + 1 } })}`,
    filename,
    line,
    column,
  };
}
