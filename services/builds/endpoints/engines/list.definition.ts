import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { EngineSchema } from "#/endpoints/builds/contracts.ts";

const InfoSchema = schema.extend(EngineSchema, {
  /** Versions that are ready. `version` is the default. */
  versions: schema.array(schema.string()),
  /** The server can also get other versions, which takes longer for the first build. */
  more: schema.boolean(),
});

export const Engines = response.ok(schema.object({ engines: schema.array(InfoSchema) }), {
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
