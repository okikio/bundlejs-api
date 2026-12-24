import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import * as schema from "@okikio/schema";
import { Deleted } from "./remove.definition.ts";

/** The host compares the token. This object only says which endpoint needs it. */
export const Administrator = Object.freeze({ id: "legacy.administrator", kind: "authentication" });

export const Unauthorized = problem.define({
  id: "legacy.unauthorized",
  type: problem.namespace("https://bundlejs.com/problems/")("unauthorized"),
  status: 401,
  title: "Unauthorized",
  description: "Send the administrator token as `Authorization: Bearer <token>`.",
});

export const Clear = endpoint.get({
  id: "legacy.clear-all-cache",
  path: "/clear-all-cache-123",
  summary: "Delete every saved result",
  tags: ["legacy"],
  authentication: Administrator,
  query: schema.object({}, { unknownKeys: "strip" }),
  responses: [Deleted],
  problems: [Unauthorized],
  deprecated: true,
});
