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
/** The folder of the routes: the `routerRoot` option, that of the `expo-router` plugin, `app` or `src/app`. */
export declare function detectExpoRouterAppRoot(root: string, explicitRoot?: string): string | undefined;
/** Replaces `require.context(...)`, and the two variables that `expo-router` passes to it. */
export declare function transformExpoRouterAndRequireContext(code: string, filename: string, options: ResolvedNativeOptions, routerAppRoot: string | undefined, registry: Map<string, ContextDescriptor>): string | null;
export declare function generateContextModuleSource(desc: ContextDescriptor): string;
export declare function readExpoConfig(root: string): Record<string, unknown> | undefined;
/** Takes `loader` and `generateMetadata`, which only a server runs, out of a route. */
export declare function removeServerExports(code: string, id: string, projectRoot: string): string | null;
