import type { SourceMapInput } from "@jridgewell/remapping";
import type { Plugin } from "vite";
import type { ResolvedNativeOptions } from "../core/adapter.ts";
import { createBabelPluginResolver, runBabelTransform } from "../core/babel.ts";
import { transformReactFastRefreshOxc } from "../core/oxc.ts";
import { toTransformResult } from "../types/rolldown.ts";

export function createReactFastRefreshPlugin(options: ResolvedNativeOptions): Plugin | null {
  if (!options.dev || !options.fastRefresh) return null;
  const tryResolve = createBabelPluginResolver(options.root);
  const babelRefresh = tryResolve("react-refresh/babel");

  return {
    name: "vite-native:react-fast-refresh",
    transform: {
      filter: {
        id: { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/, /[\\/]node_modules[\\/]/] },
      },
      handler(rawCode, rawId) {
        const id = rawId.split("?")[0] ?? rawId;
        const oxc = transformReactFastRefreshOxc(id, rawCode, {
          dev: true,
          refresh: true,
          projectRoot: options.root,
        });
        if (oxc) {
          return toTransformResult(oxc.code, oxc.map, "js");
        }
        if (!babelRefresh) return null;
        const isTs = /\.tsx?$/.test(id);
        const res = runBabelTransform(options.root, rawCode, {
          filename: id,
          envName: "development",
          babelrc: false,
          configFile: false,
          sourceMaps: true,
          parserOpts: { plugins: isTs ? ["typescript", "jsx"] : ["jsx"] },
          plugins: [[babelRefresh, { skipEnvCheck: true }]],
        });
        if (res?.code == null) return null;
        return toTransformResult(res.code, (res.map as SourceMapInput | null) ?? null);
      },
    },
  };
}
