import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { link } from "@bundle/builds/endpoints/builds";

export const badge = {
  ...link,
  /** Text on the left. */
  label: schema.defaults(schema.string({ minLength: 1, maxLength: 60 }), () => "bundlejs"),
  size: schema.defaults(schema.oneOf(["compressed", "raw"]), () => "compressed" as const),
};
export const QuerySchema = schema.object(badge);
export const Badge = response.ok(schema.string(), {
  id: "badge.svg",
  description: "The badge. When the build fails the image says so, because a README cannot show a problem.",
  contentType: "image/svg+xml",
});

export const Draw = endpoint.get({
  id: "badges.draw",
  path: "/badge",
  summary: "Draw the size of a build as SVG",
  tags: ["badges"],
  query: QuerySchema,
  responses: [Badge],
});
