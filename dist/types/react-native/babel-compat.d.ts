import type { Plugin } from "vite";
import type { NativePlatform, ResolvedNativeOptions } from "../core/adapter.js";
/**
 * Constant-folds static `Platform.select({ ios: A, android: B, native: C, default: D })` calls in production
 * so Rolldown tree-shakes dead platform branches cleanly.
 */
export declare function foldPlatformSelect(code: string, id: string, platform: NativePlatform, projectRoot?: string): string | null;
/** Creates selective Babel plugins for Worklets/Reanimated, React Compiler, user Babel plugins, and prod `Platform.select`. */
export declare function createReactBabelCompatPlugins(options: ResolvedNativeOptions): Plugin[];
