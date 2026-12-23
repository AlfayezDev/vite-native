import type { NativeFrameworkAdapter } from "../core/adapter.js";
/**
 * Default `NativeFrameworkAdapter` for standard React Native and Expo apps:
 * - Full `InitializeCore` / `react-native/setup-env` prelude + pnpm-safe `expo/AppEntry` & `expo-router/entry`
 * - Rust Oxc React Fast Refresh + client boundary propagation
 * - Expo Go & Expo Dev Client manifest middleware (`/`, `/manifest`, `/index.exp`)
 * - `expo-router` (`EXPO_ROUTER_APP_ROOT` + static `require.context` virtualizer + live route watching)
 * - Selective Worklets/Reanimated, opt-in React Compiler, `Platform.select` prod folding, and user Babel escape hatch
 */
export declare function reactNativeAdapter(): NativeFrameworkAdapter;
