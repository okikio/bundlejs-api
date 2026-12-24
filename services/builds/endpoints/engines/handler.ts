import type { Engine } from "@bundle/core";
import { bind as list } from "./list.handler.ts";

export function bind(engines: readonly Engine[]) {
  return [list(engines)] as const;
}
