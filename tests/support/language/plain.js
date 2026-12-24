class Parent {
  constructor(id) {
    this.id = id;
  }
}
export class Child extends Parent {
  id;
  static shared;
  count = 1;
  missing;
  *[Symbol.iterator]() {
    yield this.id;
  }
  #secret;
  hasSecret() {
    return #secret in this;
  }
}
export default function named() {
  return this === undefined;
}
