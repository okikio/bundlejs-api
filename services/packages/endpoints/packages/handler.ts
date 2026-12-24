import { bind as file } from "./file.handler.ts";
import { bind as inspect } from "./inspect.handler.ts";
import type { Host } from "./open.ts";

export type { Host } from "./open.ts";

/** Connect the operations to what they borrow. */
export function bind({ cache }: Host) {
  return [inspect(cache), file(cache)] as const;
}
