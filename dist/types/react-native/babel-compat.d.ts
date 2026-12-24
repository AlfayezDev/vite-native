import type { Plugin } from "vite";
import type { InlinePlatform, NativePlatform, ResolvedNativeOptions } from "../core/adapter.js";
/** Everything that makes the Worklets plugin change a file. */
export declare const WORKLET_PREFILTER_RE: RegExp;
/**
 * Replaces `Platform.OS` and `Platform.select({ ios, android, native, default })` as Metro does: wherever the name is
 * `Platform`, even if it is not React Native's. So code for the other platform is neither run nor bundled. Unlike
 * Expo's Babel preset, this leaves a parameter or a local variable of that name alone.
 */
export declare function foldPlatformSelect(code: string, id: string, platform: NativePlatform, projectRoot?: string, inline?: InlinePlatform): string | null;
/** Creates selective Babel plugins for Worklets/Reanimated, React Compiler, user Babel plugins, and prod `Platform.select`. */
export declare function createReactBabelCompatPlugins(options: ResolvedNativeOptions): Plugin[];
