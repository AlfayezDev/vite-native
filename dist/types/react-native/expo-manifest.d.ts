import type { IncomingMessage, ServerResponse } from "node:http";
import type { DevMiddlewareContext } from "../core/adapter.js";
/**
 * Serves Expo Updates / Expo Go / Expo Dev Client manifests on `/`, `/manifest`, and `/index.exp`
 * while letting browser HTML requests to `/` fall straight through to Vite's web dev server.
 */
export declare function createExpoManifestMiddleware(ctx: DevMiddlewareContext): (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
