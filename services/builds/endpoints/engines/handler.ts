import type { Engine } from "@bundle/core";
import { bind as list } from "./list.handler.ts";

export function bind(engine: Engine) {
  return [list(engine)] as const;
}
