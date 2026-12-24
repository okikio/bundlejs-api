import * as endpoint from "@okikio/server/endpoint";
import { now, view } from "./contracts.ts";

export const Summary = endpoint.get({
  id: "legacy.summary",
  path: "/",
  summary: "Bundle packages",
  description: now.build,
  ...view,
});
