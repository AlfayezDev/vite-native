import { describe, expect, test } from "bun:test";
import { resolveRuntimeVersion } from "../../src/react-native/expo-manifest.ts";

describe("Expo manifest runtime version", () => {
  const app = { version: "5.9.0", sdkVersion: "58.0.0", ios: { buildNumber: "7" }, android: { version: "5.9.1" } };
  const resolve = (config: Record<string, unknown>, platform: "ios" | "android" = "ios") =>
    resolveRuntimeVersion("/missing", { ...app, ...config }, platform);

  test("uses a fixed version, and the platform's own first", () => {
    expect(resolve({ runtimeVersion: "abc" })).toBe("abc");
    expect(resolve({ runtimeVersion: "abc", android: { runtimeVersion: "xyz" } }, "android")).toBe("xyz");
  });

  test("resolves policies like Expo CLI", () => {
    expect(resolve({ runtimeVersion: { policy: "appVersion" } })).toBe("5.9.0");
    expect(resolve({ runtimeVersion: { policy: "appVersion" } }, "android")).toBe("5.9.1");
    expect(resolve({ runtimeVersion: { policy: "nativeVersion" } })).toBe("5.9.0(7)");
    expect(resolve({ runtimeVersion: { policy: "nativeVersion" } }, "android")).toBe("5.9.1(1)");
    expect(resolve({ runtimeVersion: { policy: "sdkVersion" } })).toBe("exposdk:58.0.0");
    expect(resolve({})).toBe("exposdk:58.0.0");
  });
});
