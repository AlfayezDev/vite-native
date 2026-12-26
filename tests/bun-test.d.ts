declare module "bun:test" {
  export function beforeAll(fn: () => void | Promise<void>): void;
  export function afterAll(fn: () => void | Promise<void>): void;
  export function beforeEach(fn: () => void | Promise<void>): void;
  export function afterEach(fn: () => void | Promise<void>): void;
  export function describe(label: string, fn: () => void): void;
  type Test = (label: string, fn: () => void | Promise<void>, timeoutMs?: number) => void;
  export const test: Test & { skipIf(condition: boolean): Test };
  export interface Matchers<T> {
    toBe(expected: unknown): void;
    toEqual(expected: unknown): void;
    toContain(expected: unknown): void;
    toBeGreaterThan(expected: number): void;
    toBeGreaterThanOrEqual(expected: number): void;
    toBeDefined(): void;
    toBeTruthy(): void;
    toBeNull(): void;
    toEndWith(expected: string): void;
    toMatch(pattern: RegExp | string): void;
    toThrow(message?: string): void;
    not: Matchers<T>;
  }
  export function expect<T>(actual: T): Matchers<T>;
}
