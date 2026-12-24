import { sep } from "node:path";
import type { Plugin } from "vite";
import type { NativeFrameworkAdapter, ResolvedNativeOptions } from "../core/adapter.ts";
import { packageFile } from "../core/package-root.ts";
import { toLoadResult } from "../types/rolldown.ts";
import { createReactBabelCompatPlugins } from "./babel-compat.ts";
import { generateReactNativeVirtualEntry } from "./entry.ts";
import { createExpoManifestMiddleware } from "./expo-manifest.ts";
import {
  type ContextDescriptor,
  detectExpoRouterAppRoot,
  generateContextModuleSource,
  removeServerExports,
  transformExpoRouterAndRequireContext,
  VIRTUAL_CONTEXT_PREFIX,
  VIRTUAL_CONTEXT_SPEC_PREFIX,
} from "./expo-router.ts";
import { createReactFastRefreshPlugin } from "./fast-refresh.ts";

/**
 * Default `NativeFrameworkAdapter` for standard React Native and Expo apps:
 * - Full `InitializeCore` / `react-native/setup-env` prelude + pnpm-safe `expo/AppEntry` & `expo-router/entry`
 * - Rust Oxc React Fast Refresh + client boundary propagation
 * - Expo Go & Expo Dev Client manifest middleware (`/`, `/manifest`, `/index.exp`)
 * - `expo-router` (`EXPO_ROUTER_APP_ROOT` + static `require.context` virtualizer + live route watching)
 * - Selective Worklets/Reanimated, opt-in React Compiler, `Platform.select` prod folding, and user Babel escape hatch
 */
export function reactNativeAdapter(): NativeFrameworkAdapter {
  const contexts = new Map<string, ContextDescriptor>();
  const routerRootsByProject = new Map<string, string | undefined>();

  const getRouterRoot = (options: ResolvedNativeOptions): string | undefined => {
    const key = `${options.root}\0${options.routerRoot ?? ""}`;
    if (!routerRootsByProject.has(key)) {
      routerRootsByProject.set(key, detectExpoRouterAppRoot(options.root, options.routerRoot));
    }
    return routerRootsByProject.get(key);
  };

  return {
    name: "react-native",

    virtualEntry(options) {
      return generateReactNativeVirtualEntry(options);
    },

    hmrClientPath(options) {
      return options.dev ? packageFile("src/react-native/hmr-client.ts") : undefined;
    },

    useReactFastRefresh(options) {
      return options.dev && options.fastRefresh;
    },

    resolveId(source) {
      if (source.startsWith(VIRTUAL_CONTEXT_PREFIX)) return source;
      if (source.startsWith(VIRTUAL_CONTEXT_SPEC_PREFIX)) {
        return `${VIRTUAL_CONTEXT_PREFIX}${source.slice(VIRTUAL_CONTEXT_SPEC_PREFIX.length)}`;
      }
      return null;
    },

    load(id) {
      if (id.startsWith(VIRTUAL_CONTEXT_PREFIX)) {
        const desc = contexts.get(id);
        if (!desc) throw new Error(`vite-native: missing require.context descriptor for ${id}`);
        return toLoadResult(generateContextModuleSource(desc), "js");
      }
      return null;
    },

    transformPlugins(options) {
      const routerPlugin: Plugin = {
        name: "vite-native:expo-router-context",
        enforce: "pre",
        transform: {
          filter: {
            id: { include: /\.[cm]?[jt]sx?$/, exclude: [/^\0/] },
            code: { include: /EXPO_ROUTER_APP_ROOT|EXPO_ROUTER_IMPORT_MODE|require\.context/ },
          },
          handler(rawCode, rawId) {
            const id = rawId.split("?")[0] ?? rawId;
            const rewritten = transformExpoRouterAndRequireContext(
              rawCode,
              id,
              options,
              getRouterRoot(options),
              contexts,
            );
            return rewritten === null ? null : { code: rewritten, map: null };
          },
        },
      };

      const routesPlugin: Plugin = {
        name: "vite-native:expo-routes",
        enforce: "pre",
        transform: {
          filter: {
            id: { include: /\.[jt]sx?$/, exclude: [/^\0/, /[\\/]node_modules[\\/]/] },
            code: { include: /\bexport\b[^;=(]*\b(?:loader|generateMetadata)\b|^\s*['"]use dom['"]/m },
          },
          handler(rawCode, rawId) {
            const id = rawId.split("?")[0] ?? rawId;
            if (/^(?:\s|\/\/.*\n|\/\*[\s\S]*?\*\/)*['"]use dom['"]/.test(rawCode)) {
              throw new Error(`vite-native: DOM components ("use dom") are not supported yet: ${id}`);
            }
            const routes = getRouterRoot(options);
            if (!routes || !id.startsWith(`${routes.replaceAll("\\", "/")}/`)) return null;
            const code = removeServerExports(rawCode, id, options.root);
            return code === null ? null : { code, map: null };
          },
        },
      };

      const compatPlugins = createReactBabelCompatPlugins(options);
      const refreshPlugin = createReactFastRefreshPlugin(options);
      return [
        routerPlugin,
        ...(options.babelPreset === "expo" ? [routesPlugin] : []),
        ...compatPlugins,
        ...(refreshPlugin ? [refreshPlugin] : []),
      ];
    },

    configureDevMiddleware(ctx) {
      return createExpoManifestMiddleware(ctx);
    },

    onFileEvent(event, absFilePath, _options, ctx) {
      if (event !== "add" && event !== "unlink") return;
      for (const [id, desc] of contexts) {
        const prefix = desc.dir.endsWith(sep) ? desc.dir : `${desc.dir}${sep}`;
        if (absFilePath.startsWith(prefix) && ctx.hasModule(id)) {
          ctx.invalidate(id);
        }
      }
    },

    invalidateCaches() {
      routerRootsByProject.clear();
    },
  };
}
