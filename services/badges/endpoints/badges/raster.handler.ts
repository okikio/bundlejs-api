import type { PngType } from "#/resources/png.ts";
import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import { Png, Raster } from "./raster.definition.ts";
import { type BuildsType, sizeOf } from "./size.ts";
import { svg } from "./svg.ts";

export function bind(builds: BuildsType, png: PngType) {
  return endpoint.handler(Raster, async ({ input }) => {
    const { scale, ...query } = input.query;
    const { badge, cache } = await sizeOf(query, builds);
    const image = await png(svg(badge), Number(scale));
    return response.create(Png, new Response(image).body, { headers: { "cache-control": cache } });
  });
}
