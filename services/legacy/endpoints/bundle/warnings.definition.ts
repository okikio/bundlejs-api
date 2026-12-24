import * as endpoint from "@okikio/server/endpoint";
import { now, view } from "./contracts.ts";

export const Warnings = endpoint.get({
  id: "legacy.warnings",
  path: "/warnings",
  summary: "The warnings of a build",
  description: now.warnings,
  ...view,
});
