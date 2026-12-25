"use strict";
var __importMetaUrl = require("node:url").pathToFileURL(__filename).href;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/plugins/metro.ts
var metro_exports = {};
__export(metro_exports, {
  webOnly: () => webOnly
});
module.exports = __toCommonJS(metro_exports);
function webOnly(config) {
  if (typeof config === "function") return ((...args) => webOnly(config(...args)));
  if (config instanceof Promise) return config.then(webOnly);
  if (process.argv.includes("--eager")) return config;
  const { resolver } = config;
  const next = resolver?.resolveRequest;
  const resolveRequest = (context, name, platform) => {
    if (platform === "android" || platform === "ios") throw new Error(explain(platform));
    return (next ?? context.resolveRequest)(context, name, platform);
  };
  return { ...config, resolver: { ...resolver, resolveRequest } };
}
function explain(platform) {
  const fix = process.argv.includes("export:embed") ? "Run `npx vite-native init` and `npx expo prebuild`, so that Gradle and Xcode use it." : "Run `npx vite-native dev`, `android`, `ios` or `export` instead.";
  return `This app bundles ${platform} with vite-native, not with Metro. ${fix} To go back to Metro, remove \`webOnly\` from metro.config.js.`;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  webOnly
});
