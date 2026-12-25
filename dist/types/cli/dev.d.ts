import { type NativeDevServerHandle } from "../core/dev-server.js";
export type DevOptions = {
    readonly root: string;
    readonly port?: number;
    readonly host?: string;
    readonly entryFile?: string;
    readonly resetCache?: boolean;
};
export declare function exitAfterFlush(status: number): Promise<never>;
export declare function detectLanIp(): string | undefined;
/** Whether vite-native already serves this app on the port, for example from another terminal. */
export declare function isServing({ root, port }: DevOptions): Promise<boolean>;
export declare function startServer({ port, host, ...options }: DevOptions): Promise<NativeDevServerHandle>;
/** Runs the dev server until it is stopped, with its shortcuts in the terminal. */
export declare function runDev(options: DevOptions): Promise<never>;
