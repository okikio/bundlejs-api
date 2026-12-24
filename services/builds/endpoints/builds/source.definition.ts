import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { NotFound, ParametersSchema } from "./contracts.ts";

export const SourceSchema = schema.object({
  entry: schema.string(),
  /** Content by path. For a link this is the code that exports the packages. */
  files: schema.record(schema.string(), schema.string()),
});
export const Source = response.ok(SourceSchema, {
  id: "build.source",
  description: "The files of the request. A build that failed has them too.",
});

export const Show = endpoint.get({
  id: "builds.source",
  path: "/:id/source",
  summary: "Read the source that was built",
  tags: ["builds"],
  param: ParametersSchema,
  responses: [Source],
  problems: [NotFound],
});
