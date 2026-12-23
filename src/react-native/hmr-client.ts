import type {
  DevRuntimeApplyFn,
  HMRClientNativeInterface,
  HmrClientMessage,
  HmrPatchModule,
  HmrServerMessage,
  LogLevel,
} from "../types/protocol.ts";

type WsInstance = {
  readyState: number;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: (() => void) | null;
  send(data: string): void;
  close(): void;
};

type DevRuntimeGlobals = {
  __vn_apply?: DevRuntimeApplyFn;
  __notifyFastRefreshComplete?: () => void;
  performance?: { mark?: (name: string, options?: unknown) => void };
  WebSocket?: new (url: string) => WsInstance;
};

let socket: WsInstance | null = null;
let enabled = true;
let connected = false;
let currentCompileError: string | null = null;
const pendingUpdates: Array<{
  modules: readonly HmrPatchModule[];
  changedIds: readonly string[];
  inverseDeps: Readonly<Record<string, readonly string[]>>;
  changeId?: string;
}> = [];
const pendingLogs: Array<[LogLevel, readonly unknown[]]> = [];
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let socketUrl: string | null = null;

function lazyRequire<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

function getDevLoadingView(): { showMessage(msg: string, type: string): void; hide(): void } | null {
  return lazyRequire(() => {
    const mod = require("react-native/Libraries/Utilities/DevLoadingView");
    return (mod.default ?? mod) as { showMessage(msg: string, type: string): void; hide(): void };
  });
}

function getDevSettings(): { reload?(reason?: string): void } | null {
  return lazyRequire(() => {
    const mod = require("react-native/Libraries/Utilities/DevSettings");
    return (mod.default ?? mod) as { reload?(reason?: string): void };
  });
}

function getLogBox(): { clearAllLogs?(): void } | null {
  return lazyRequire(() => {
    const mod = require("react-native/Libraries/LogBox/LogBox");
    return (mod.default ?? mod) as { clearAllLogs?(): void };
  });
}

function dismissRedbox(): void {
  const redBox = lazyRequire(() => {
    const mod = require("react-native/Libraries/NativeModules/specs/NativeRedBox");
    return (mod.default ?? mod) as { dismiss?(): void } | null;
  });
  if (redBox?.dismiss) {
    try {
      redBox.dismiss();
      return;
    } catch {
      /* fall through */
    }
  }
  const exceptions = lazyRequire(() => {
    const mod = require("react-native/Libraries/Core/NativeExceptionsManager");
    return (mod.default ?? mod) as { dismissRedbox?(): void } | null;
  });
  try {
    exceptions?.dismissRedbox?.();
  } catch {
    /* ignore */
  }
}

function showCompileError(): void {
  if (currentCompileError === null) return;
  dismissRedbox();
  const message = `TransformError ${currentCompileError}`;
  currentCompileError = null;
  const err = new Error(message) as Error & { preventSymbolication?: boolean };
  err.name = "CompileError";
  err.preventSymbolication = true;
  throw err;
}

function emitFastRefreshComplete(): void {
  const g = globalThis as unknown as DevRuntimeGlobals;
  try {
    g.performance?.mark?.("Fast Refresh - Update done", {
      detail: { devtools: { dataType: "marker", color: "primary", tooltipText: "Fast Refresh ⚛" } },
    });
  } catch {
    /* ignore */
  }
  try {
    g.__notifyFastRefreshComplete?.();
  } catch {
    /* ignore */
  }
}

function formatArg(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
  try {
    const json = JSON.stringify(value);
    return json !== undefined ? json : String(value);
  } catch {
    return String(value);
  }
}

function sendJson(payload: HmrClientMessage): void {
  if (!socket || !connected) return;
  try {
    socket.send(JSON.stringify(payload));
  } catch {
    /* ignore */
  }
}

function flushLogs(): void {
  if (!connected || pendingLogs.length === 0) return;
  const queued = pendingLogs.splice(0, pendingLogs.length);
  for (const [level, data] of queued) {
    sendJson({ type: "log", level, data: data.map(formatArg) });
  }
}

function applyPatch(
  modules: readonly HmrPatchModule[],
  changedIds: readonly string[],
  inverseDeps: Readonly<Record<string, readonly string[]>>,
): void {
  const apply = (globalThis as unknown as DevRuntimeGlobals).__vn_apply;
  if (!apply) {
    getDevSettings()?.reload?.("vite-native runtime unavailable");
    return;
  }
  const loading = getDevLoadingView();
  currentCompileError = null;
  loading?.showMessage("Refreshing...", "refresh");
  try {
    dismissRedbox();
    getLogBox()?.clearAllLogs?.();
    const origin = socketUrl?.replace(/^ws/, "http").replace(/\/__vite_native_hmr.*$/, "") ?? "";
    const named = modules.map((m) => (m.url ? { ...m, url: origin + m.url } : m));
    const accepted = apply(named, changedIds, inverseDeps);
    if (!accepted) {
      getDevSettings()?.reload?.("Fast Refresh full reload");
    } else {
      emitFastRefreshComplete();
    }
  } finally {
    loading?.hide();
  }
}

function connect(): void {
  if (!socketUrl) return;
  const WS = (globalThis as unknown as DevRuntimeGlobals).WebSocket;
  if (!WS) return;
  try {
    const ws = new WS(socketUrl);
    socket = ws;
    ws.onopen = () => {
      connected = true;
      flushLogs();
    };
    ws.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      let msg: HmrServerMessage;
      try {
        msg = JSON.parse(event.data) as HmrServerMessage;
      } catch {
        return;
      }
      if (msg.type === "reload") {
        getDevSettings()?.reload?.("vite-native reload");
        return;
      }
      if (msg.type === "error") {
        currentCompileError = msg.frame ? `${msg.message}\n\n${msg.frame}` : msg.message;
        if (enabled) showCompileError();
        return;
      }
      if (msg.type === "update") {
        if (!enabled) {
          pendingUpdates.push({
            modules: msg.modules,
            changedIds: msg.changedIds,
            inverseDeps: msg.inverseDeps,
            changeId: msg.changeId,
          });
          return;
        }
        applyPatch(msg.modules, msg.changedIds, msg.inverseDeps);
      }
    };
    ws.onerror = () => {
      connected = false;
    };
    ws.onclose = () => {
      connected = false;
      socket = null;
      if (reconnectTimer === null && socketUrl) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, 1200);
      }
    };
  } catch {
    connected = false;
  }
}

const ViteNativeHMRClient: HMRClientNativeInterface = {
  enable(): void {
    enabled = true;
    if (pendingUpdates.length > 0) {
      const queued = pendingUpdates.splice(0, pendingUpdates.length);
      for (const patch of queued) {
        applyPatch(patch.modules, patch.changedIds, patch.inverseDeps);
      }
    }
    showCompileError();
  },

  disable(): void {
    enabled = false;
  },

  registerBundle(): void {
    // Single Vite entry graph already tracks all modules for this platform.
  },

  log(level: LogLevel, data: readonly unknown[]): void {
    if (!connected) {
      pendingLogs.push([level, data]);
      if (pendingLogs.length > 100) pendingLogs.shift();
      return;
    }
    sendJson({ type: "log", level, data: data.map(formatArg) });
  },

  setup(
    platform: string,
    _bundleEntry: string,
    host: string,
    port: number | string,
    isEnabled: boolean,
    scheme = "http",
  ): void {
    enabled = isEnabled;
    const wsScheme = scheme === "https" ? "wss" : "ws";
    const portSuffix = port !== "" && port !== undefined && port !== null ? `:${port}` : "";
    socketUrl = `${wsScheme}://${host}${portSuffix}/__vite_native_hmr?platform=${encodeURIComponent(platform)}`;
    connect();
  },
};

export default ViteNativeHMRClient;
