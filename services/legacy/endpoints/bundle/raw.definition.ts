import * as endpoint from "@okikio/server/endpoint";
import { now, view } from "./contracts.ts";

export const Raw = endpoint.get({
  id: "legacy.raw",
  path: "/raw",
  summary: "Everything about a build",
  description: now.build,
  ...view,
});
