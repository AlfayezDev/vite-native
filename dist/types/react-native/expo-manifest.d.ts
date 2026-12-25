import type { IncomingMessage, ServerResponse } from "node:http";
import type { DevMiddlewareContext, NativePlatform } from "../core/adapter.js";
/** Mirrors `Updates.getRuntimeVersionAsync` in `@expo/config-plugins`. Fingerprints exist only in native builds. */
export declare function resolveRuntimeVersion(root: string, exp: Record<string, unknown>, platform: NativePlatform): string;
/** The manifest that Expo Go and development builds ask for. A browser that opens `/` gets the web app instead. */
export declare function createExpoManifestMiddleware(ctx: DevMiddlewareContext): (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
