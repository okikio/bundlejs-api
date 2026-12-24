import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { NotFound, ParametersSchema } from "./contracts.ts";

export const Analysis = response.ok(schema.string(), {
  id: "build.analysis",
  description: "Each module and its share of the output, as text. `modules` has the same as JSON.",
  contentType: "text/plain; charset=utf-8",
});

export const Analyze = endpoint.get({
  id: "builds.analysis",
  path: "/:id/analysis",
  summary: "Read a report about the size",
  tags: ["builds"],
  param: ParametersSchema,
  responses: [Analysis],
  problems: [NotFound],
});
