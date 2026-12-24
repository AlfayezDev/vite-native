import type { NativePlatform, ResolvedNativeOptions } from "../core/adapter.js";
export declare const VIRTUAL_CONTEXT_PREFIX = "\0vite-native:context:";
export declare const VIRTUAL_CONTEXT_SPEC_PREFIX = "virtual:vite-native/context/";
export type ContextDescriptor = {
    id: string;
    dir: string;
    recursive: boolean;
    regExpSource: string;
    regExpFlags: string;
    mode: "sync" | "lazy";
    platform: NativePlatform;
};
/** Detects `expo-router` app root directory (`routerRoot` option -> `app.config` plugin -> `app/` -> `src/app/`). */
export declare function detectExpoRouterAppRoot(root: string, explicitRoot?: string): string | undefined;
/**
 * Rewrites `process.env.EXPO_ROUTER_APP_ROOT`, `process.env.EXPO_ROUTER_IMPORT_MODE`, and static
 * `require.context(...)` calls in one AST pass without Babel.
 */
export declare function transformExpoRouterAndRequireContext(code: string, filename: string, options: ResolvedNativeOptions, routerAppRoot: string | undefined, registry: Map<string, ContextDescriptor>): string | null;
/** Emits a Metro/Webpack-compatible `require.context` virtual module. */
export declare function generateContextModuleSource(desc: ContextDescriptor): string;
export declare function readExpoAppConfigSafe(root: string): Record<string, unknown> | undefined;
/** Takes `loader` and `generateMetadata`, which only a server runs, out of a route. */
export declare function removeServerExports(code: string, id: string, projectRoot: string): string | null;
