import { matchesGlob } from "node:path";

type Pattern = string | RegExp;
type Patterns = Pattern | readonly Pattern[];
type Filter = Patterns | { include?: Patterns; exclude?: Patterns };

function matchesAny(patterns: Patterns, value: string, matchesText: (value: string, text: string) => boolean): boolean {
  return [patterns].flat().some((pattern) => {
    if (typeof pattern === "string") return matchesText(value, pattern);
    pattern.lastIndex = 0;
    return pattern.test(value);
  });
}

function matches(filter: unknown, value: string, matchesText: (value: string, text: string) => boolean): boolean {
  if (!filter) return true;
  const isList = typeof filter === "string" || filter instanceof RegExp || Array.isArray(filter);
  const { include, exclude } = (isList ? { include: filter } : filter) as Exclude<Filter, Patterns>;
  if (exclude && matchesAny(exclude, value, matchesText)) return false;
  return !include || matchesAny(include, value, matchesText);
}

/** Whether a plugin hook wants a file, read as Rolldown reads it: text is a glob for the path, and a part of the code. */
export function matchesHookFilter(
  filter: { id?: unknown; code?: unknown } | undefined,
  id: string,
  code = "",
): boolean {
  return (
    matches(filter?.id, id, (value, glob) => matchesGlob(value.replaceAll("\\", "/"), glob)) &&
    matches(filter?.code, code, (value, text) => value.includes(text))
  );
}
