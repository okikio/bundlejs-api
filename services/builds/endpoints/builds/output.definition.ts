import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { NotFound, ParametersSchema } from "./contracts.ts";

export const Output = response.ok(schema.string(), {
  id: "build.output",
  description: "The bundled JavaScript.",
  contentType: "text/javascript; charset=utf-8",
});

export const Download = endpoint.get({
  id: "builds.output",
  path: "/:id/output",
  summary: "Download the output",
  tags: ["builds"],
  param: ParametersSchema,
  responses: [Output],
  problems: [NotFound],
});
