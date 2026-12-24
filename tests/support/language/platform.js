import * as everything from "./platform-module";
import DefaultPlatform, { Platform, Platform as Renamed } from "./platform-module";

export const ran = [];
const arm = (name) => {
  ran.push(name);
  return name;
};
const call = (value) => (typeof value === "function" ? value() : value);
const extra = { other: "spread" };

export const values = {
  os: Platform.OS,
  isIos: Platform.OS === "ios",
  member: everything.Platform.OS,
  renamed: Renamed.OS,
  default: DefaultPlatform.OS,
  computed: Platform["OS"],
  optional: Platform?.OS,
  select: Platform.select({ ios: arm("ios"), android: arm("android"), default: arm("default") }),
  strings: Platform.select({ "ios": arm("ios string"), "native": arm("native string") }),
  fallback: Platform.select({ ios: arm("ios only"), default: arm("fallback") }),
  nothing: Platform.select({ ios: arm("nothing") }),
  nested: Platform.select({ ios: arm("ios outer"), default: Platform.select({ android: [arm("inner"), Platform.OS], ios: arm("ios inner") }) }),
  method: call(Platform.select({
    ios: () => "ios method",
    android() {
      return Platform.OS;
    },
  })),
  spread: Platform.select({ ...extra, android: arm("beside spread") }),
  dynamic: Platform.select({ ["other"]: arm("computed key"), android: arm("beside computed key") }),
  variable: Platform.select(extra),
  inFunction: (() => Platform.select({ ios: arm("ios function"), android: arm("android function") }))(),
  global: require("./platform-global"),
};
