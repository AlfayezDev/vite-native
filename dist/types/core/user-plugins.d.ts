import type { Plugin, ResolvedConfig } from "vite";
import type { NativePlatform } from "./adapter.js";
export declare const isWebOnlyPlugin: (name: string) => boolean;
/** Leaves out Vite's own plugins, web-only ones, and `viteNative()` itself. */
export declare const isUserNativePlugin: (plugin: Plugin) => boolean;
/** Whether Vite would hand this plugin JavaScript instead of TypeScript or JSX. */
export declare const expectsJavaScript: (plugin: Plugin) => boolean;
export declare function toJavaScript(code: string, id: string, dev: boolean): Promise<{
    code: string;
    map: string;
} | null>;
/** Runs the config hooks of the plugins from `vite.config`, as `vite build` would. */
export declare function resolveUserPlugins(root: string, plugins: Plugin[], dev: boolean): Promise<ResolvedConfig>;
/**
 * Prepares the resolved plugins for Rolldown. They only resolve, load and transform modules: hooks that write output
 * are meant for a web build.
 */
export declare function createUserBuildPlugins(config: ResolvedConfig, platform: NativePlatform, dev: boolean): Promise<{
    pre: Plugin[];
    normal: Plugin[];
}>;
