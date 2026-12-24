import { transform as esbuildTransform } from "esbuild";
import type { Plugin, ResolvedConfig } from "vite";
import type { NativePlatform } from "./adapter.ts";
import { loadVite, withViteSafeErrorCapture } from "./options.ts";

const WEB_ONLY_PLUGIN_RE =
  /^(?:vite:|builtin:|@vitejs\/plugin-react|vite-plugin-react|react-refresh|@tailwindcss\/vite)/;

export const isWebOnlyPlugin = (name: string): boolean => WEB_ONLY_PLUGIN_RE.test(name);

/** Leaves out Vite's own plugins, web-only ones, and `viteNative()` itself. */
export const isUserNativePlugin = (plugin: Plugin): boolean =>
  !isWebOnlyPlugin(plugin.name) && !/^vite-native(?::|$)/.test(plugin.name);

/** Whether Vite would hand this plugin JavaScript instead of TypeScript or JSX. */
export const expectsJavaScript = (plugin: Plugin): boolean =>
  Boolean(plugin.transform) && plugin.enforce !== "pre" && isUserNativePlugin(plugin);

export async function toJavaScript(
  code: string,
  id: string,
  dev: boolean,
): Promise<{ code: string; map: string } | null> {
  const ext = /\.([cm]?ts|tsx|jsx)$/.exec(id)?.[1];
  if (!ext) return null;
  const out = await esbuildTransform(code, {
    loader: ext === "tsx" || ext === "jsx" ? ext : "ts",
    target: "es2022",
    jsx: "automatic",
    jsxDev: dev,
    sourcemap: "external",
    sourcefile: id,
  });
  return { code: out.code, map: out.map };
}

const BUILD_HOOKS = ["buildStart", "resolveId", "load", "transform"] as const;

/** Runs the config hooks of the plugins from `vite.config`, as `vite build` would. */
export async function resolveUserPlugins(root: string, plugins: Plugin[], dev: boolean): Promise<ResolvedConfig> {
  const { resolveConfig } = await loadVite(root);
  const inlineConfig = { root, configFile: false as const, plugins, mode: dev ? "development" : "production" };
  return withViteSafeErrorCapture(() => resolveConfig(inlineConfig, "build", inlineConfig.mode));
}

/**
 * Prepares the resolved plugins for Rolldown. They only resolve, load and transform modules: hooks that write output
 * are meant for a web build.
 */
export async function createUserBuildPlugins(
  config: ResolvedConfig,
  platform: NativePlatform,
  dev: boolean,
): Promise<{ pre: Plugin[]; normal: Plugin[] }> {
  const environment = {
    name: platform,
    mode: "build",
    config: { ...config, consumer: "server" },
    getTopLevelConfig: () => config,
  };
  const active: Plugin[] = [];
  const add = async (candidate: unknown, enforce?: Plugin["enforce"]): Promise<void> => {
    const plugin = (await candidate) as Plugin | Plugin[] | false | null | undefined;
    if (!plugin) return;
    if (Array.isArray(plugin)) {
      for (const item of plugin) await add(item, enforce);
      return;
    }
    const applied = await (plugin.applyToEnvironment as ((env: unknown) => unknown) | undefined)?.(environment);
    if (applied === false) return;
    if (applied && typeof applied === "object") return add(applied, plugin.enforce);
    active.push({ ...plugin, enforce: plugin.enforce ?? enforce });
  };
  // Vite's alias plugin, which comes before any of the app's, only matters here when a plugin has added an alias.
  const viteAlias = config.plugins.find((plugin) => plugin.name === "alias");
  const hasAlias = config.resolve.alias.some(({ find }) => !String(find).includes("@vite"));
  for (const plugin of config.plugins) {
    if ((plugin !== viteAlias || hasAlias) && isUserNativePlugin(plugin)) await add(plugin);
  }

  const bound = active.map((plugin) => {
    const out: Record<string, unknown> = { name: plugin.name, enforce: plugin.enforce };
    for (const name of BUILD_HOOKS) {
      const hook = plugin[name] as unknown;
      if (!hook) continue;
      const run = (typeof hook === "function" ? hook : (hook as { handler: unknown }).handler) as (
        ...args: unknown[]
      ) => unknown;
      const handler = function (this: { environment?: unknown }, ...args: unknown[]) {
        this.environment ??= environment;
        return run.apply(this, args);
      };
      out[name] = typeof hook === "function" ? handler : { ...hook, handler };
    }
    return out as unknown as Plugin;
  });
  const normal = bound.filter((p) => p.enforce !== "pre");
  if (normal.some(expectsJavaScript)) {
    normal.unshift({ name: "vite-native:to-javascript", transform: (code, id) => toJavaScript(code, id, dev) });
  }
  return { pre: bound.filter((p) => p.enforce === "pre"), normal };
}
