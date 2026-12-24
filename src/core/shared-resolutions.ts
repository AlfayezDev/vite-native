import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

type Resolution = string | { id: string } | null | undefined;

const SCOPE_MARKERS = ["package.json", "node_modules", "tsconfig.json", "jsconfig.json"];

/**
 * Reuses resolved imports within one build. Two files share an answer when they ask for the same target in the same way
 * and nothing between them could change it, such as a nested `node_modules`.
 */
export class SharedResolutions {
  private readonly answers = new Map<string, NonNullable<Resolution>>();
  private readonly scopes = new Map<string, string | null>();

  /** Undefined when the answer must not be shared. */
  key(source: string, importer: string | undefined, kind: string | undefined): string | undefined {
    if (!importer || importer.startsWith("\0") || source.startsWith("\0") || source.includes("?")) return undefined;
    const dir = dirname(importer);
    const scope = this.scopeOf(dir);
    if (scope === null) return undefined;
    let target = source;
    if (/^\.\.?(?:\/|$)/.test(source)) {
      // `./foo/` only matches a folder, `./foo` also a file.
      target = resolve(dir, source) + (/(?:^|\/)\.{0,2}$/.test(source) ? "/" : "");
    }
    return `${kind}\0${scope}\0${target}`;
  }

  get(key: string, importer: string): NonNullable<Resolution> | undefined {
    const answer = this.answers.get(key);
    return answer && !mayBeVariantOf(importer, answer) ? answer : undefined;
  }

  set(key: string, importer: string, answer: Resolution): void {
    if (answer && !mayBeVariantOf(importer, answer)) this.answers.set(key, answer);
  }

  /** The nearest folder that can influence how imports resolve, or null if that depends on the file itself. */
  private scopeOf(dir: string): string | null {
    const known = this.scopes.get(dir);
    if (known !== undefined) return known;
    const parent = dirname(dir);
    const isScope =
      parent === dir ||
      basename(parent) === "node_modules" ||
      SCOPE_MARKERS.some((name) => existsSync(join(dir, name)));
    const scope = isScope ? (hasProjectReferences(dir) ? null : dir) : this.scopeOf(parent);
    this.scopes.set(dir, scope);
    return scope;
  }
}

/** With `references`, each file can belong to another project with its own `paths`. */
function hasProjectReferences(dir: string): boolean {
  try {
    return readFileSync(join(dir, "tsconfig.json"), "utf8").includes('"references"');
  } catch {
    return false;
  }
}

/** `Foo.android.js` importing `./Foo` skips itself, so its answer differs from everyone else's. */
function mayBeVariantOf(importer: string, answer: NonNullable<Resolution>): boolean {
  const id = typeof answer === "string" ? answer : answer.id;
  const name = basename(importer);
  const stem = importer.slice(0, importer.length - name.length) + (name.split(".")[0] ?? name);
  return id.startsWith(stem) && /^(?:$|[./\\])/.test(id.slice(stem.length));
}
