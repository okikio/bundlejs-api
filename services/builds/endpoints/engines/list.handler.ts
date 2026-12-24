import type { Engine } from "@bundle/core";
import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import { Engines, List } from "./list.definition.ts";

export function bind({ name, version }: Engine) {
  return endpoint.handler(List, () => response.create(Engines, { engines: [{ name, version }] }));
}
