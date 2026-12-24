/** Views of one build. The path only selects a default, because a parameter can select any view on any path. */
import * as gateway from "@okikio/server/gateway";
import * as service from "@okikio/server/service";
import { Analysis, Analyze } from "./analysis.definition.ts";
import { Badge, Raster, RasterAlias } from "./badge.definition.ts";
import { File } from "./file.definition.ts";
import { Metafile } from "./metafile.definition.ts";
import { Raw } from "./raw.definition.ts";
import { Summary } from "./summary.definition.ts";
import { Warnings } from "./warnings.definition.ts";

export const Definition = service.define({
  id: "legacy.bundle",
  path: "/",
  endpoints: [Summary, Raw, Warnings, File, Metafile, Analysis, Analyze, Badge, Raster, RasterAlias],
});
export const Mount = gateway.mount(Definition, { origin: "https://legacy.internal" });

export * as replies from "./contracts.ts";
export { Analysis, Analyze, Badge, File, Metafile, Raster, RasterAlias, Raw, Summary, Warnings };
