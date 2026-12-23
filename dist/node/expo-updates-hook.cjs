"use strict";
var __importMetaUrl = require("node:url").pathToFileURL(__filename).href;
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/plugins/expo-updates-hook.ts
var import_node_fs = require("node:fs");
var import_node_module = __toESM(require("node:module"), 1);
var import_node_os = require("node:os");
var import_node_path = require("node:path");
var EXPO_UPDATES_CLI = "expo/internal/unstable-expo-updates-cli-exports";
var moduleWithLoad = import_node_module.default;
var load = moduleWithLoad._load;
var overrides = {
  createMetroServerAndBundleRequestAsync: async () => ({ server: { end() {
  } }, bundleRequest: {} }),
  exportEmbedAssetsAsync: async (_server, _request, root, options) => {
    const bundler = new URL("./bundler.js", __importMetaUrl).href;
    const { buildNativeBundle } = await import(bundler);
    const outDir = (0, import_node_fs.mkdtempSync)((0, import_node_path.join)((0, import_node_os.tmpdir)(), "vite-native-updates-"));
    try {
      const { platform, entryFile, dev } = options;
      const built = await buildNativeBundle({ root, platform, entryFile, dev, bytecode: false, minify: false, outDir });
      console.log(`vite-native: listed ${built.assetCount} assets for expo-updates (${platform})`);
      return built.discoveredAssets;
    } finally {
      (0, import_node_fs.rmSync)(outDir, { recursive: true, force: true });
    }
  }
};
moduleWithLoad._load = function(request, ...rest) {
  if (request !== EXPO_UPDATES_CLI) return load.call(this, request, ...rest);
  return new Proxy(overrides, {
    get: (own, key) => key in own ? own[key] : load(request, ...rest)[key]
  });
};
