import * as endpoint from "@okikio/server/endpoint";
import { now, view } from "./contracts.ts";

export const File = endpoint.get({
  id: "legacy.file",
  path: "/file",
  summary: "The bundle",
  description: now.output,
  ...view,
});
