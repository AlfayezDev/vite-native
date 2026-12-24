class Tool {
  constructor() {
    this.own = "own";
  }
  inherited() {
    return "inherited";
  }
}
module.exports = new Tool();
Object.defineProperty(module.exports, "hidden", { value: "hidden", enumerable: false });
module.exports.addLate = (name) => {
  module.exports[name] = "late";
};
