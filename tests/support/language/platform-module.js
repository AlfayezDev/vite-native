// Not the real one, so that the results show whether `Platform.OS` was read or replaced.
exports.Platform = { OS: "read", select: (arms) => (arms.other ? arms.other : "selected") };
exports.default = exports.Platform;
