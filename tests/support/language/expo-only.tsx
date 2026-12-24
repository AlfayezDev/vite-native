// What only Expo's Babel preset compiles. Other apps get an empty version of this file.
type Item = { a: string; b: string };

function add(_: unknown, __: string, descriptor: PropertyDescriptor): PropertyDescriptor {
  const run = descriptor.value as () => number;
  return { ...descriptor, value: () => run() + 1 };
}
function listed(target: object, name: string): void {
  const type = target.constructor as { fields?: string[] };
  type.fields = [...(type.fields ?? []), name];
}
class Decorated {
  @listed name = "x";
  @listed other?: string;
  plain?: string;
  @add run(): number {
    return 1;
  }
}

/** Its types decide what React Compiler memoizes by. */
export function Compiled({ item, press }: { item: Item | number; press?: () => void }) {
  const join = () => (item as Item).a + (item as Item).b;
  const first = () => {
    press!();
    return (item as Item).a;
  };
  return <view join={join} first={first} />;
}
export function Widget() {
  "widget";
  const items = [1];
  return <view items={items} />;
}
const memoSize = (component: unknown) => /\bc\)?\((\d+)\)/.exec(String(component))?.[1] ?? "none";

const scope = globalThis as unknown as Record<string, unknown>;
scope.__ExpoImportMetaRegistry ??= { url: "app://bundle" };

export const values: Record<string, unknown> = {
  decorators: [new Decorated().run(), (Decorated as { fields?: string[] }).fields, Object.keys(new Decorated())],
  "import.meta": [typeof import.meta.url, (import.meta as unknown) === scope.__ExpoImportMetaRegistry],
  constants: [process.env.EXPO_SERVER, process.env.EXPO_BASE_URL, process.env.EXPO_OS],
  "React Compiler": [memoSize(Compiled), memoSize(Widget)],
};
