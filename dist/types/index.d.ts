export { type ExpoExportMetadata, type ExportNativeOptions, type ExportNativeResult, exportNativeUpdate, } from "./cli/export.js";
export type { BabelEscapeHatch, BabelPluginSpec, DevMiddlewareContext, NativeFrameworkAdapter, NativePlatform, ResolvedNativeOptions, ViteNativeOptions, WatchInvalidationContext, WorkletsOption, } from "./core/adapter.js";
export { createAndroidKeepXml, createExpoUpdatesEmbeddedManifest, type ExpoUpdatesEmbeddedAsset, type ExpoUpdatesEmbeddedManifest, filterPlatformAssetScales, } from "./core/assets.js";
export { type NativeDevServerHandle, type NativeDevServerOptions, startNativeDevServer } from "./core/dev-server.js";
export { buildNativeBundle, compileToHermesBytecode, findHermesc, type NativeBuildOptions, type NativeBuildResult, } from "./core/hermes.js";
export { type ViteNativeExpoPluginOptions, withViteNative } from "./plugins/expo.js";
export { type ViteNativePluginOptions, viteNative, viteNative as default } from "./plugins/vite.js";
export { reactNativeAdapter } from "./react-native/adapter.js";
export type { BundleAssetSummary, DevRuntimeApplyFn, ExpoUpdatesManifest, HMRClientNativeInterface, HmrClientMessage, HmrPatchModule, HmrServerMessage, LogLevel, MessageSocketMethod, MessageSocketRpc, NativeBundleManifest, OpenStackFrameRequest, SymbolicateInputFrame, SymbolicateOutputFrame, SymbolicateRequest, SymbolicateResponse, } from "./types/protocol.js";
