exports.self = typeof this;
exports.functionSelf = (function () {
  return typeof this;
})();
