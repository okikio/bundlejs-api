/**
 * The size of a build as an image, for a README.
 *
 * ```text
 * GET /v1/badge?q=react      draw    SVG
 * GET /v1/badge.png?q=react  raster  PNG
 * ```
 */
import * as gateway from "@okikio/server/gateway";
import * as service from "@okikio/server/service";
import { Draw } from "./draw.definition.ts";
import { Raster } from "./raster.definition.ts";

export const Definition = service.define({ id: "badges", path: "/v1", endpoints: [Draw, Raster] });
export const Mount = gateway.mount(Definition, { origin: "https://badges.internal" });

export { Badge, Draw, QuerySchema } from "./draw.definition.ts";
export { Png, Raster } from "./raster.definition.ts";
