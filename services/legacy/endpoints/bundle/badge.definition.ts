import * as endpoint from "@okikio/server/endpoint";
import { now, view } from "./contracts.ts";

export const Badge = endpoint.get({
  id: "legacy.badge",
  path: "/badge",
  summary: "The size as a badge",
  description: now.badge,
  ...view,
});

export const Raster = endpoint.get({
  id: "legacy.badge.raster",
  path: "/badge/raster",
  summary: "A PNG badge",
  description: now.badge,
  ...view,
});

export const RasterAlias = endpoint.get({
  id: "legacy.badge.raster-alias",
  path: "/badge-raster",
  summary: "The same as `/badge/raster`",
  description: now.badge,
  ...view,
});
