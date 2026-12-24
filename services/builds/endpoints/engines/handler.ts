import type { Engines } from "@bundle/core";
import { bind as list } from "./list.handler.ts";

export function bind(engines: Engines) {
  return [list(engines)] as const;
}
