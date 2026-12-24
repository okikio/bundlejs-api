import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";

export const Document = response.stream(schema.unknown(), { id: "legacy.well-known", description: "The file." });

/** An unknown name is `404` with an empty body, which is not a problem document. So the response is raw. */
export const WellKnown = endpoint.get({
  id: "legacy.well-known",
  path: "/.well-known/:file",
  param: schema.object({ file: schema.string() }),
  responses: [Document],
  rawResponse: true,
  internal: true,
});
