import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { NotFound, ParametersSchema } from "./contracts.ts";

export const WarningSchema = schema.object({
  text: schema.string(),
  /** Absent when the warning is not about one place. */
  package: schema.optional(schema.string()),
  path: schema.optional(schema.string()),
  /** Starts at 1. */
  line: schema.optional(schema.number({ integer: true })),
  /** Starts at 0. */
  column: schema.optional(schema.number({ integer: true })),
});
export const Warnings = response.ok(schema.object({ warnings: schema.array(WarningSchema) }), {
  id: "build.warnings",
  description: "What the engine noticed. The build still works.",
});

export const Warn = endpoint.get({
  id: "builds.warnings",
  path: "/:id/warnings",
  summary: "Read the warnings",
  tags: ["builds"],
  param: ParametersSchema,
  responses: [Warnings],
  problems: [NotFound],
});
