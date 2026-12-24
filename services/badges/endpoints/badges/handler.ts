import { bind as draw, type Host } from "./draw.handler.ts";

export type { Host } from "./draw.handler.ts";

/** Connect the operation to what it borrows. */
export function bind(host: Host) {
  return [draw(host)] as const;
}
