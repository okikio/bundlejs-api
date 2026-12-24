import type { Engines as EnginesType } from "@bundle/core";
import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import { Engines, List } from "./list.definition.ts";

export function bind(engines: EnginesType) {
  return endpoint.handler(List, () => response.create(Engines, { engines: engines.list.map(({ versions, ...engine }) => ({ ...engine, versions: [...versions] })) }));
}
