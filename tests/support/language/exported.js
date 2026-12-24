import { other } from "./exported-other";

export const constant = "original";
export function replaced() {
  return "original";
}
export const callsReplaced = () => replaced();
export let changing = 0;
export function change() {
  changing++;
}
export class Exported {}
const local = "original";
function listed() {
  return "original";
}
export { local as renamed, listed, other };
export { again } from "./exported-other";
export * from "./exported-star";
export * from "./exported-star-too";
export * from "./cjs-late";
import * as nested from "./exported-star";
export { nested };
export default function byDefault() {
  return "original";
}
