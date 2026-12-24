import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { badge } from "./draw.definition.ts";

export const Png = response.stream(schema.unknown(), {
  id: "badge.png",
  description: "The badge as PNG, for places that do not show SVG, such as an email.",
  contentType: "image/png",
});

export const Raster = endpoint.get({
  id: "badges.raster",
  path: "/badge.png",
  summary: "Draw the size of a build as PNG",
  tags: ["badges"],
  query: schema.object({
    ...badge,
    /** Pixels for each point. The badge is 20 pixels high at `1`. Use `2` or more, and set the height, for a sharp image. */
    scale: schema.defaults(schema.oneOf(["1", "2", "3", "4"]), () => "1" as const),
  }),
  responses: [Png],
});
