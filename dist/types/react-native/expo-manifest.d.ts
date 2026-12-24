import type { IncomingMessage, ServerResponse } from "node:http";
import type { DevMiddlewareContext, NativePlatform } from "../core/adapter.js";
/** Mirrors `Updates.getRuntimeVersionAsync` in `@expo/config-plugins`. Fingerprints exist only in native builds. */
export declare function resolveRuntimeVersion(root: string, exp: Record<string, unknown>, platform: NativePlatform): string;
/**
 * Serves Expo Updates / Expo Go / Expo Dev Client manifests on `/`, `/manifest`, and `/index.exp`
 * while letting browser HTML requests to `/` fall straight through to Vite's web dev server.
 */
export declare function createExpoManifestMiddleware(ctx: DevMiddlewareContext): (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
