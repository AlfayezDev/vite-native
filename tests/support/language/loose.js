exports.self = [this === globalThis, this === module.exports];
exports.functionSelf = (function () {
  return this === globalThis;
})();
exports.frozen = (() => {
  const frozen = Object.freeze({ a: 1 });
  try {
    frozen.a = 2;
    return "ignored";
  } catch {
    return "throws";
  }
})();
exports.arguments = (function (a) {
  a = 2;
  return arguments[0];
})(1);
exports.undeclared = (() => {
  try {
    __undeclared = 1;
    return "allowed";
  } catch {
    return "throws";
  }
})();
exports.strict = () => require("./strict");
exports.module = () => import("./plain");
