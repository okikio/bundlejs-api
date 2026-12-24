import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { query } from "#/endpoints/bundle/query.ts";

export const Deleted = response.ok(schema.string(), {
  id: "legacy.deleted",
  description: "The saved results are gone.",
  contentType: "text/plain; charset=utf-8",
});

export const Remove = endpoint.get({
  id: "legacy.delete-cache",
  path: "/delete-cache",
  summary: "Delete the saved results of one build",
  tags: ["legacy"],
  query,
  responses: [Deleted],
  rawResponse: true,
  deprecated: true,
});
