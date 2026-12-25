import type { PluginOption } from "vite";
import type { NativePlatform, ViteNativeOptions } from "../core/adapter.js";
export type { BabelOptions, BabelPluginSpec, DevMiddlewareContext, NativeFrameworkAdapter, NativePlatform, ResolvedNativeOptions, ViteNativeOptions, WatchInvalidationContext, WorkletsOption, } from "../core/adapter.js";
export type ViteNativePluginOptions = Omit<ViteNativeOptions, "platform" | "dev" | "root"> & {
    /** The platforms that `vite dev` serves (default `["android", "ios"]`). */
    platforms?: readonly NativePlatform[];
    /** The port that apps connect to (default `8081`). `"shared"` uses the port of Vite's own server. */
    port?: number | "shared";
    /** The address to listen on, when `port` is not that of Vite (default `"0.0.0.0"`). */
    host?: string;
    /** React Native DevTools (default `true`, except with `NODE_ENV=test`). */
    devMiddleware?: boolean;
    /** Receives the `console` calls of devices, instead of the terminal. */
    onDeviceLog?: (platform: NativePlatform, level: string, args: readonly string[]) => void;
    /** What `vite build` builds: the web app (default), or a native bundle for `buildPlatform`. */
    target?: "web" | "native";
    /** The platform of the native bundle (default `"android"`). */
    buildPlatform?: NativePlatform;
    /** Aliases for native code only, on top of `resolve.alias`. */
    alias?: Record<string, string>;
    /** Whether the native bundle is Hermes bytecode (default `true`). */
    bytecode?: boolean;
};
export declare function viteNative(options?: ViteNativePluginOptions): PluginOption;
export default viteNative;
