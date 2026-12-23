import type { PluginOption } from "vite";
import type { NativePlatform, ViteNativeOptions } from "../core/adapter.js";
export type { BabelEscapeHatch, BabelPluginSpec, DevMiddlewareContext, NativeFrameworkAdapter, NativePlatform, ResolvedNativeOptions, ViteNativeOptions, WatchInvalidationContext, WorkletsOption, } from "../core/adapter.js";
export type ViteNativePluginOptions = Omit<ViteNativeOptions, "platform" | "dev" | "root"> & {
    /** Native platforms to enable in dev (default `["android", "ios"]`). */
    platforms?: readonly NativePlatform[];
    /**
     * Port for the React Native / Expo `:8081` packager protocol in `vite dev`.
     * - `"shared"`: mount directly onto Vite's own HTTP server.
     * - `number` (default `8081`): mounts directly if Vite is on that port, or starts a sidecar listener
     *   sharing the same `ViteDevServer` (so Web stays on `:5173` while iOS/Android connect to `:8081`).
     */
    port?: number | "shared";
    /** Host for the sidecar native listener when running alongside web Vite (default `"0.0.0.0"`). */
    host?: string;
    /** Mount `@react-native/dev-middleware` for Hermes DevTools (default `true` outside `NODE_ENV=test`). */
    devMiddleware?: boolean;
    /** Custom callback for forwarded device `console.*` logs. */
    onDeviceLog?: (platform: NativePlatform, level: string, args: readonly string[]) => void;
    /** When `"native"`, `vite build` emits a native Hermes bundle for `buildPlatform` instead of a web build. */
    target?: "web" | "native";
    /** Target platform for `vite build` when `target === "native"` (default `"android"`). */
    buildPlatform?: NativePlatform;
    /** Additional native-only module aliases (merged over shared Vite `resolve.alias`, excluding web-only `react-native-web` remaps). */
    alias?: Record<string, string>;
    /** Compile `vite build` native output to `.hbc` bytecode (default `true`). */
    bytecode?: boolean;
};
export declare function viteNative(options?: ViteNativePluginOptions): PluginOption;
export default viteNative;
