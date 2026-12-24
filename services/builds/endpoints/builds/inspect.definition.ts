import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { BuildSchema, FailedSchema, NotFound, ParametersSchema, RunningSchema } from "./contracts.ts";

export const StatusSchema = schema.union([BuildSchema, RunningSchema, FailedSchema]);
export const Status = response.ok(StatusSchema, { id: "build.status", description: "The state of the build." });

export const Inspect = endpoint.get({
  id: "builds.inspect",
  path: "/:id",
  summary: "Read a build",
  tags: ["builds"],
  param: ParametersSchema,
  responses: [Status],
  problems: [NotFound],
});
