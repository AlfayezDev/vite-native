globalThis.Platform = { OS: "global read", select: () => "global selected" };
exports.os = Platform.OS;
exports.select = Platform.select({ android: "android", ios: "ios" });
Platform.OS = "written";
exports.written = globalThis.Platform.OS;
