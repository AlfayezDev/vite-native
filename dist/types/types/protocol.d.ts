import type { NativePlatform } from "../core/adapter.js";
export type LogLevel = "trace" | "info" | "warn" | "error" | "log" | "group" | "groupCollapsed" | "groupEnd" | "debug";
export type HmrPatchModule = {
    readonly id: string;
    readonly code: string;
    readonly deps: Readonly<Record<string, string>>;
    /** Server path that names this revision in stack traces and debuggers; its source map is at `<path>.map`. */
    readonly url?: string;
};
export type HmrServerMessage = {
    readonly type: "connected";
} | {
    readonly type: "update";
    readonly modules: readonly HmrPatchModule[];
    readonly changedIds: readonly string[];
    readonly inverseDeps: Readonly<Record<string, readonly string[]>>;
    readonly changeId: string;
    readonly elapsedMs?: number;
} | {
    readonly type: "error";
    readonly message: string;
    readonly filename?: string;
    readonly line?: number;
    readonly column?: number;
    readonly frame?: string;
} | {
    readonly type: "reload";
};
export type HmrClientMessage = {
    readonly type: "log";
    readonly level: LogLevel;
    readonly data: readonly string[];
};
export type MessageSocketMethod = "reload" | "devMenu";
export type MessageSocketRpc = {
    readonly version: 2;
    readonly method: MessageSocketMethod;
    readonly params?: Readonly<Record<string, unknown>>;
};
export type SymbolicateInputFrame = {
    readonly file?: string | null;
    readonly lineNumber?: number | null;
    readonly column?: number | null;
    readonly methodName?: string | null;
};
export type SymbolicateOutputFrame = {
    readonly file: string | null;
    readonly lineNumber: number | null;
    readonly column: number | null;
    readonly methodName: string | null;
    readonly collapse: boolean;
};
export type SymbolicateRequest = {
    readonly stack: readonly SymbolicateInputFrame[];
};
export type SymbolicateResponse = {
    readonly stack: readonly SymbolicateOutputFrame[];
    readonly codeFrame: {
        readonly content: string;
        readonly location: {
            readonly row: number;
            readonly column: number;
        };
        readonly fileName: string;
    } | null;
};
export type OpenStackFrameRequest = {
    readonly file: string;
    readonly lineNumber?: number;
    readonly column?: number;
};
export type ExpoUpdatesManifest = {
    readonly id: string;
    readonly createdAt: string;
    readonly runtimeVersion: string;
    readonly launchAsset: {
        readonly key: "bundle";
        readonly contentType: "application/javascript";
        readonly url: string;
    };
    readonly assets: readonly unknown[];
    readonly metadata: Readonly<Record<string, unknown>>;
    readonly extra: {
        readonly eas?: {
            readonly projectId: string;
        };
        readonly expoClient: Readonly<Record<string, unknown>> & {
            readonly hostUri: string;
        };
        readonly expoGo: {
            readonly debuggerHost: string;
            readonly developer: {
                readonly tool: "expo-cli";
                readonly projectRoot: string;
            };
            readonly packagerOpts: {
                readonly dev: boolean;
            };
            readonly mainModuleName: string;
        };
        readonly scopeKey: string;
    };
};
export type BundleAssetSummary = {
    readonly name: string;
    readonly type: string;
    readonly httpServerLocation: string;
    readonly scales: readonly number[];
    readonly hash: string;
    readonly width?: number;
    readonly height?: number;
};
export type NativeBundleManifest = {
    readonly bundler: "vite-native-rolldown";
    readonly platform: NativePlatform;
    readonly dev: boolean;
    readonly bytecode: boolean;
    readonly bundle: string;
    readonly bundleSha256: string;
    readonly sourcemap: string;
    readonly jsBytes: number;
    readonly hbcBytes: number;
    readonly moduleCount: number;
    readonly assets: readonly BundleAssetSummary[];
};
export type DevRuntimeApplyFn = (modules: readonly HmrPatchModule[], changedIds: readonly string[], inverseDeps: Readonly<Record<string, readonly string[]>>) => boolean;
export type HMRClientNativeInterface = {
    enable(): void;
    disable(): void;
    registerBundle(requestUrl: string): void;
    log(level: LogLevel, data: readonly unknown[]): void;
    setup(platform: string, bundleEntry: string, host: string, port: number | string, isEnabled: boolean, scheme?: string): void;
};
export declare function parseHmrServerMessage(raw: string): HmrServerMessage | null;
export declare function parseHmrClientMessage(raw: string): HmrClientMessage | null;
export declare function parseSymbolicateRequest(raw: string): SymbolicateRequest | null;
export declare function parseOpenStackFrameRequest(raw: string): OpenStackFrameRequest | null;
export declare function isNativePlatform(value: unknown): value is NativePlatform;
export declare function assertNativePlatform(value: unknown, context: string): NativePlatform;
