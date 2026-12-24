const Name = "view";
exports.element = <Name id={1} />;
exports.functionSelf = (function () {
  return this === globalThis;
})();
