import type { startFor } from "./start.ts";
import * as endpoint from "@okikio/server/endpoint";
import { Create } from "./create.definition.ts";

export function bind(start: ReturnType<typeof startFor>) {
  return endpoint.handler(Create, ({ input }) => start(input.json));
}
