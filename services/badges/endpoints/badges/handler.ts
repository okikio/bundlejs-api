import type { PngType } from "#/resources/png.ts";
import type { BuildsType } from "./size.ts";
import { bind as draw } from "./draw.handler.ts";
import { bind as raster } from "./raster.handler.ts";

/** What this service borrows from its host. */
export interface Host {
  readonly builds: BuildsType;
  readonly png: PngType;
}

/** Connect the operations to what they borrow. */
export function bind({ builds, png }: Host) {
  return [draw(builds), raster(builds, png)] as const;
}
