import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { BytesSchema, IdSchema, NotFound, ParametersSchema } from "./contracts.ts";

export const ModuleSchema = schema.object({
  /** Absent for the source of the request. */
  package: schema.optional(schema.string()),
  path: schema.string(),
  /** Part of the output that comes from this module, before compression. */
  bytes: BytesSchema,
});
export const ModulesSchema = schema.object({ id: IdSchema, modules: schema.array(ModuleSchema) });
export const Modules = response.ok(ModulesSchema, {
  id: "build.modules",
  description: "Modules in the output, largest first.",
});

export const List = endpoint.get({
  id: "builds.modules",
  path: "/:id/modules",
  summary: "See what the output consists of",
  tags: ["builds"],
  param: ParametersSchema,
  responses: [Modules],
  problems: [NotFound],
});
