import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import { Badge, Draw } from "./draw.definition.ts";
import { type BuildsType, sizeOf } from "./size.ts";
import { svg } from "./svg.ts";

export function bind(builds: BuildsType) {
  return endpoint.handler(Draw, async ({ input }) => {
    const { badge, cache } = await sizeOf(input.query, builds);
    // Always 200, because a browser and GitHub show a broken image for any other status
    return response.create(Badge, svg(badge), { headers: { "cache-control": cache } });
  });
}
