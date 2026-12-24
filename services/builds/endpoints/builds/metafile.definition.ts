import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { NotFound, ParametersSchema } from "./contracts.ts";

/** Tools for esbuild read this, such as https://esbuild.github.io/analyze. It has the same format for rolldown. */
export const Metafile = response.ok(schema.unknown(), {
  id: "build.metafile",
  description: "Inputs, outputs and imports, in the metafile format of esbuild.",
});

export const Describe = endpoint.get({
  id: "builds.metafile",
  path: "/:id/metafile",
  summary: "Download the metafile",
  tags: ["builds"],
  param: ParametersSchema,
  responses: [Metafile],
  problems: [NotFound],
});
