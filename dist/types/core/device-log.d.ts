import type { LogLevel } from "../types/protocol.js";
import type { NativePlatform } from "./adapter.js";
/** Prints device logs the way Metro does: `%c` styles are dropped, groups indent, collapsed groups stay hidden. */
export declare function createDeviceLogger(platform: NativePlatform, print?: (line: string) => void, collapsedTimeoutMs?: number): {
    log(level: LogLevel, data: readonly string[]): void;
    reset(): void;
};
