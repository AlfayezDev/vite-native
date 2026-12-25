import type { Server as HttpServer, IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import type { EnvironmentOptions, Plugin, ViteDevServer } from "vite";
import { type LogLevel } from "../types/protocol.js";
import type { NativePlatform, ResolvedNativeOptions, ViteNativeOptions } from "./adapter.js";
import { NativeDevBundler } from "./dev-bundle.js";
import { type NativeResolverContext } from "./resolve.js";
export type NativeDevServerOptions = Omit<ViteNativeOptions, "platform" | "dev"> & {
    port?: number;
    host?: string | boolean;
    platforms?: readonly NativePlatform[];
    onDeviceLog?: (platform: NativePlatform, level: LogLevel, args: readonly string[]) => void;
    devMiddleware?: boolean;
};
export type NativeDevServerHandle = {
    server: ViteDevServer;
    port: number;
    url: string;
    reloadAll(): void;
    openDevMenu(): void;
    bundlerFor(platform: NativePlatform): NativeDevBundler;
    close(): Promise<void>;
};
export type PlatformBundleSetup = {
    optsByPlatform: Map<NativePlatform, ResolvedNativeOptions>;
    ctxByPlatform: Map<NativePlatform, NativeResolverContext>;
    pluginsByPlatform: Map<NativePlatform, {
        resolve: Plugin;
        transforms: Plugin[];
    }>;
    plugins: Plugin[];
    environments: Record<string, EnvironmentOptions>;
    define: Record<string, string>;
    alias: Record<string, string>;
    configFiles: readonly string[];
};
export declare function createNativeEnvironmentSetup(input: Omit<ViteNativeOptions, "platform" | "dev">, platforms: readonly NativePlatform[], userConfig: {
    alias: Record<string, string>;
    define: Record<string, string>;
    configFiles?: readonly string[];
}): PlatformBundleSetup;
export type AttachedNativeProtocol = {
    reloadAll(): void;
    openDevMenu(): void;
    bundlerFor(platform: NativePlatform): NativeDevBundler;
    handleRequest(req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void>;
    handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean;
    close(): void;
};
/** Answers what React Native and Expo ask of a dev server, for `vite-native dev` as well as for the Vite plugin. */
export declare function attachNativeDevProtocol(viteServer: ViteDevServer, setup: PlatformBundleSetup, options: {
    root: string;
    port: number;
    platforms: readonly NativePlatform[];
    httpServer?: HttpServer | null;
    onDeviceLog?: (platform: NativePlatform, level: LogLevel, args: readonly string[]) => void;
    devMiddleware?: boolean;
    entryFile?: string;
}): AttachedNativeProtocol;
/** A wildcard listener can start next to one bound to a loopback address, and each then gets part of the requests. */
export declare function assertPortFree(port: number): Promise<void>;
export declare function startNativeDevServer(input?: NativeDevServerOptions): Promise<NativeDevServerHandle>;
