import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { EngineSchema } from "#/endpoints/builds/contracts.ts";

export const Engines = response.ok(schema.object({ engines: schema.array(EngineSchema) }), {
  id: "engines.list",
  description: "Engines and their versions.",
});

export const List = endpoint.get({
  id: "engines.list",
  path: "/",
  summary: "List the engines",
  tags: ["engines"],
  responses: [Engines],
});
