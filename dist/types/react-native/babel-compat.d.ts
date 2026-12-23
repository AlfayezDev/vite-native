import type { Plugin } from "vite";
import type { NativePlatform, ResolvedNativeOptions } from "../core/adapter.js";
/**
 * Scope-safe constant folding for React Native's `Platform.select({ ios, android, native, default })`
 * and `Platform.OS` in production. Only folds verified imports of `Platform` from `react-native`
 * (including aliases like `import { Platform as RNPlatform }`) and never touches shadowed local bindings.
 */
export declare function foldPlatformSelect(code: string, id: string, platform: NativePlatform, projectRoot?: string): string | null;
/** Creates selective Babel plugins for Worklets/Reanimated, React Compiler, user Babel plugins, and prod `Platform.select`. */
export declare function createReactBabelCompatPlugins(options: ResolvedNativeOptions): Plugin[];
