export type ViteNativeExpoPluginOptions = {
    /** Enable Vite 8 / Rolldown bundler for Android Gradle and iOS Xcode builds (default `true`). */
    enabled?: boolean;
    /** Package name used by Gradle & Xcode to locate `dist/node/cli.js` (default `"vite-native"`). */
    packageName?: string;
};
export declare function applyGradleViteBundler(contents: string, enableVite?: boolean, packageName?: string): string;
export declare function applyXcodeViteEnv(contents: string, enableVite?: boolean, packageName?: string): string;
export type ExpoConfigLike = Record<string, unknown> & {
    _internal?: {
        projectRoot?: string;
    };
};
export type ExpoConfigPlugin<T> = (config: ExpoConfigLike, options?: T) => ExpoConfigLike;
export declare const withViteNative: ExpoConfigPlugin<ViteNativeExpoPluginOptions | undefined>;
export default withViteNative;
