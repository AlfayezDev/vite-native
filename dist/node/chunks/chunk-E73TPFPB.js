// src/types/protocol.ts
var VALID_LOG_LEVELS = /* @__PURE__ */ new Set([
  "trace",
  "info",
  "warn",
  "error",
  "log",
  "group",
  "groupCollapsed",
  "groupEnd",
  "debug"
]);
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isStringArray(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}
function isHmrPatchModule(value) {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "string" || typeof value.code !== "string" || !isRecord(value.deps)) return false;
  for (const v of Object.values(value.deps)) {
    if (typeof v !== "string") return false;
  }
  return true;
}
function parseHmrServerMessage(raw) {
  let parsed;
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
      ...typeof parsed.filename === "string" ? { filename: parsed.filename } : {},
      ...typeof parsed.line === "number" ? { line: parsed.line } : {},
      ...typeof parsed.column === "number" ? { column: parsed.column } : {},
      ...typeof parsed.frame === "string" ? { frame: parsed.frame } : {}
    };
  }
  if (parsed.type === "update" && Array.isArray(parsed.modules) && parsed.modules.every(isHmrPatchModule) && isStringArray(parsed.changedIds) && isRecord(parsed.inverseDeps) && typeof parsed.changeId === "string") {
    const inverseDeps = {};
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
      ...typeof parsed.elapsedMs === "number" ? { elapsedMs: parsed.elapsedMs } : {}
    };
  }
  return null;
}
function parseHmrClientMessage(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.type !== "log" || !isStringArray(parsed.data)) return null;
  const level = typeof parsed.level === "string" && VALID_LOG_LEVELS.has(parsed.level) ? parsed.level : "log";
  return { type: "log", level, data: parsed.data };
}
function parseSymbolicateRequest(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed.stack === void 0) return { stack: [] };
  if (!Array.isArray(parsed.stack)) return null;
  const stack = [];
  for (const item of parsed.stack) {
    if (!isRecord(item)) return null;
    stack.push({
      file: typeof item.file === "string" ? item.file : null,
      lineNumber: typeof item.lineNumber === "number" ? item.lineNumber : null,
      column: typeof item.column === "number" ? item.column : null,
      methodName: typeof item.methodName === "string" ? item.methodName : null
    });
  }
  return { stack };
}
function parseOpenStackFrameRequest(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || typeof parsed.file !== "string" || parsed.file.length === 0) return null;
  return {
    file: parsed.file,
    ...typeof parsed.lineNumber === "number" ? { lineNumber: parsed.lineNumber } : {},
    ...typeof parsed.column === "number" ? { column: parsed.column } : {}
  };
}
function isNativePlatform(value) {
  return value === "ios" || value === "android";
}
function assertNativePlatform(value, context) {
  if (!isNativePlatform(value)) {
    throw new Error(`${context}: platform must be "android" or "ios", got ${JSON.stringify(value)}`);
  }
  return value;
}

export {
  parseHmrServerMessage,
  parseHmrClientMessage,
  parseSymbolicateRequest,
  parseOpenStackFrameRequest,
  isNativePlatform,
  assertNativePlatform
};
