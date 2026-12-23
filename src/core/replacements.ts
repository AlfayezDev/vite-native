export type Replacement = { start: number; end: number; text: string };

export const countLines = (text: string): number => text.split("\n").length - 1;

/** Applies edits that don't overlap. Later lines keep their number, because the result is used without a source map. */
export function applyReplacements(code: string, replacements: readonly Replacement[]): string {
  const sorted = [...replacements].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = code;
  let lastStart = Number.POSITIVE_INFINITY;
  for (const { start, end, text } of sorted) {
    if (end > lastStart) continue;
    const missing = countLines(code.slice(start, end)) - countLines(text);
    out = out.slice(0, start) + text + "\n".repeat(Math.max(0, missing)) + out.slice(end);
    lastStart = start;
  }
  return out;
}
