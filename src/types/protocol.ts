import type { NativePlatform } from "../core/adapter.ts";

export type LogLevel = "trace" | "info" | "warn" | "error" | "log" | "group" | "groupCollapsed" | "groupEnd" | "debug";

export type HmrPatchModule = {
  readonly id: string;
  readonly code: string;
  readonly deps: Readonly<Record<string, string>>;
  /** Server path that names this revision in stack traces and debuggers; its source map is at `<path>.map`. */
  readonly url?: string;
};

export type HmrServerMessage =
  | { readonly type: "connected" }
  | {
      readonly type: "update";
      readonly modules: readonly HmrPatchModule[];
      readonly changedIds: readonly string[];
      readonly inverseDeps: Readonly<Record<string, readonly string[]>>;
      readonly changeId: string;
      readonly elapsedMs?: number;
    }
  | {
      readonly type: "error";
      readonly message: string;
      readonly filename?: string;
      readonly line?: number;
      readonly column?: number;
      readonly frame?: string;
    }
  | { readonly type: "reload" };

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
    readonly location: { readonly row: number; readonly column: number };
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
    readonly eas?: { readonly projectId: string };
    readonly expoClient: Readonly<Record<string, unknown>> & { readonly hostUri: string };
    readonly expoGo: {
      readonly debuggerHost: string;
      readonly developer: {
        readonly tool: "expo-cli";
        readonly projectRoot: string;
      };
      readonly packagerOpts: { readonly dev: boolean };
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

export type DevRuntimeApplyFn = (
  modules: readonly HmrPatchModule[],
  changedIds: readonly string[],
  inverseDeps: Readonly<Record<string, readonly string[]>>,
) => boolean;

export type HMRClientNativeInterface = {
  enable(): void;
  disable(): void;
  registerBundle(requestUrl: string): void;
  log(level: LogLevel, data: readonly unknown[]): void;
  setup(
    platform: string,
    bundleEntry: string,
    host: string,
    port: number | string,
    isEnabled: boolean,
    scheme?: string,
  ): void;
};

const VALID_LOG_LEVELS: ReadonlySet<string> = new Set([
  "trace",
  "info",
  "warn",
  "error",
  "log",
  "group",
  "groupCollapsed",
  "groupEnd",
  "debug",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isHmrPatchModule(value: unknown): value is HmrPatchModule {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "string" || typeof value.code !== "string" || !isRecord(value.deps)) return false;
  for (const v of Object.values(value.deps)) {
    if (typeof v !== "string") return false;
  }
  return true;
}

export function parseHmrServerMessage(raw: string): HmrServerMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || typeof parsed.type !== "string") return null;

  if (parsed.type === "connected") return { type: "connected" };
  if (parsed.type === "reload") return { type: "reload" };
  if (parsed.type === "error" && typeof parsed.message === "string") {
    return {
      type: "error",
      message: parsed.message,
      ...(typeof parsed.filename === "string" ? { filename: parsed.filename } : {}),
      ...(typeof parsed.line === "number" ? { line: parsed.line } : {}),
      ...(typeof parsed.column === "number" ? { column: parsed.column } : {}),
      ...(typeof parsed.frame === "string" ? { frame: parsed.frame } : {}),
    };
  }
  if (
    parsed.type === "update" &&
    Array.isArray(parsed.modules) &&
    parsed.modules.every(isHmrPatchModule) &&
    isStringArray(parsed.changedIds) &&
    isRecord(parsed.inverseDeps) &&
    typeof parsed.changeId === "string"
  ) {
    const inverseDeps: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(parsed.inverseDeps)) {
      if (!isStringArray(v)) return null;
      inverseDeps[k] = v;
    }
    return {
      type: "update",
      modules: parsed.modules,
      changedIds: parsed.changedIds,
      inverseDeps,
      changeId: parsed.changeId,
      ...(typeof parsed.elapsedMs === "number" ? { elapsedMs: parsed.elapsedMs } : {}),
    };
  }
  return null;
}

export function parseHmrClientMessage(raw: string): HmrClientMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.type !== "log" || !isStringArray(parsed.data)) return null;
  const level: LogLevel =
    typeof parsed.level === "string" && VALID_LOG_LEVELS.has(parsed.level) ? (parsed.level as LogLevel) : "log";
  return { type: "log", level, data: parsed.data };
}

export function parseSymbolicateRequest(raw: string): SymbolicateRequest | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed.stack === undefined) return { stack: [] };
  if (!Array.isArray(parsed.stack)) return null;
  const stack: SymbolicateInputFrame[] = [];
  for (const item of parsed.stack) {
    if (!isRecord(item)) return null;
    stack.push({
      file: typeof item.file === "string" ? item.file : null,
      lineNumber: typeof item.lineNumber === "number" ? item.lineNumber : null,
      column: typeof item.column === "number" ? item.column : null,
      methodName: typeof item.methodName === "string" ? item.methodName : null,
    });
  }
  return { stack };
}

export function parseOpenStackFrameRequest(raw: string): OpenStackFrameRequest | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || typeof parsed.file !== "string" || parsed.file.length === 0) return null;
  return {
    file: parsed.file,
    ...(typeof parsed.lineNumber === "number" ? { lineNumber: parsed.lineNumber } : {}),
    ...(typeof parsed.column === "number" ? { column: parsed.column } : {}),
  };
}

export function isNativePlatform(value: unknown): value is NativePlatform {
  return value === "ios" || value === "android";
}

export function assertNativePlatform(value: unknown, context: string): NativePlatform {
  if (!isNativePlatform(value)) {
    throw new Error(`${context}: platform must be "android" or "ios", got ${JSON.stringify(value)}`);
  }
  return value;
}
