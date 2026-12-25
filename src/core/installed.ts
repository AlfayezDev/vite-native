import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { packageRoot } from "./package-root.ts";

const requireFrom = (root: string): NodeRequire => createRequire(join(resolve(root), "package.json"));

export function resolveFromAny(requires: readonly NodeRequire[], specifier: string): string | undefined {
  for (const require of requires) {
    try {
      return require.resolve(specifier);
    } catch {
      // Not installed for this one.
    }
  }
  return undefined;
}

export const resolveFromApp = (root: string, specifier: string): string | undefined =>
  resolveFromAny([requireFrom(root)], specifier);

export const hasInstalledPackage = (root: string, name: string): boolean =>
  resolveFromApp(root, `${name}/package.json`) !== undefined;

/** Every chain starts at the app, and finds each package from the one before it. Strict pnpm hides them otherwise. */
export function requiresAlong(root: string, chains: readonly (readonly string[])[]): NodeRequire[] {
  const app = requireFrom(root);
  const found = new Map<string, NodeRequire>();
  for (const chain of chains) {
    let from = app;
    for (const name of chain) {
      const manifest = resolveFromAny([from], `${name}/package.json`);
      if (!manifest) break;
      from = createRequire(manifest);
      if (!found.has(manifest)) found.set(manifest, from);
    }
  }
  return [app, ...found.values(), requireFrom(packageRoot)];
}

export function resolveRolldown(specifier: string, projectRoot: string = packageRoot): string {
  for (const root of [projectRoot, packageRoot]) {
    const vite = resolveFromApp(root, "vite/package.json");
    const rolldown = vite && resolveFromAny([createRequire(vite)], specifier);
    if (rolldown) return rolldown;
  }
  throw new Error("vite-native: could not find Rolldown, which comes with Vite 8");
}
