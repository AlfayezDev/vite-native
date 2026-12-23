import { describe, expect, test } from "bun:test";
import { validatePort, validateViteNativeOptions } from "../../src/types/config.ts";
import {
  assertNativePlatform,
  parseHmrClientMessage,
  parseHmrServerMessage,
  parseOpenStackFrameRequest,
  parseSymbolicateRequest,
} from "../../src/types/protocol.ts";

describe("Unit: E2E protocol & config runtime validators", () => {
  test("parseHmrServerMessage validates discriminated variants and rejects malformed payloads", () => {
    expect(parseHmrServerMessage(`{"type":"connected"}`)).toEqual({ type: "connected" });
    expect(parseHmrServerMessage(`{"type":"reload"}`)).toEqual({ type: "reload" });
    expect(parseHmrServerMessage(`{"type":"error","message":"boom","line":12}`)).toEqual({
      type: "error",
      message: "boom",
      line: 12,
    });
    expect(
      parseHmrServerMessage(
        JSON.stringify({
          type: "update",
          modules: [{ id: "/a.tsx", code: "x", deps: { "./b": "/b.ts" } }],
          changedIds: ["/a.tsx"],
          inverseDeps: { "/a.tsx": ["/entry.tsx"] },
          changeId: "android-1",
          elapsedMs: 4,
        }),
      ),
    ).toEqual({
      type: "update",
      modules: [{ id: "/a.tsx", code: "x", deps: { "./b": "/b.ts" } }],
      changedIds: ["/a.tsx"],
      inverseDeps: { "/a.tsx": ["/entry.tsx"] },
      changeId: "android-1",
      elapsedMs: 4,
    });

    expect(parseHmrServerMessage("not-json")).toBeNull();
    expect(parseHmrServerMessage(`{"type":"update","modules":"bad"}`)).toBeNull();
    expect(parseHmrServerMessage(`{"type":"error"}`)).toBeNull();
    expect(parseHmrServerMessage(`{"type":"unknown"}`)).toBeNull();
  });

  test("parseHmrClientMessage, parseSymbolicateRequest, and parseOpenStackFrameRequest validate wire JSON", () => {
    expect(parseHmrClientMessage(`{"type":"log","level":"warn","data":["hi"]}`)).toEqual({
      type: "log",
      level: "warn",
      data: ["hi"],
    });
    expect(parseHmrClientMessage(`{"type":"log","level":"bogus","data":["hi"]}`)).toEqual({
      type: "log",
      level: "log",
      data: ["hi"],
    });
    expect(parseHmrClientMessage(`{"type":"log","data":[123]}`)).toBeNull();

    expect(parseSymbolicateRequest(`{"stack":[{"file":"a.js","lineNumber":3}]}`)).toEqual({
      stack: [{ file: "a.js", lineNumber: 3, column: null, methodName: null }],
    });
    expect(parseSymbolicateRequest(`{"stack":"not-an-array"}`)).toBeNull();

    expect(parseOpenStackFrameRequest(`{"file":"src/App.tsx","lineNumber":10}`)).toEqual({
      file: "src/App.tsx",
      lineNumber: 10,
    });
    expect(parseOpenStackFrameRequest(`{"file":""}`)).toBeNull();
  });

  test("config and port validators reject invalid options with clear errors", () => {
    expect(assertNativePlatform("ios", "test")).toBe("ios");
    expect(assertNativePlatform("android", "test")).toBe("android");
    expect(validatePort(8081)).toBe(8081);
    expect(validatePort(0)).toBe(0);

    let threwPlatform = false;
    try {
      assertNativePlatform("web", "test");
    } catch {
      threwPlatform = true;
    }
    expect(threwPlatform).toBe(true);

    let threwPort = false;
    try {
      validatePort(70000);
    } catch {
      threwPort = true;
    }
    expect(threwPort).toBe(true);

    let threwCss = false;
    try {
      validateViteNativeOptions({ platform: "android", css: "invalid" as "ignore" });
    } catch {
      threwCss = true;
    }
    expect(threwCss).toBe(true);
  });
});
