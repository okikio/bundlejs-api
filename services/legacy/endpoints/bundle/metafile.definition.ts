import * as endpoint from "@okikio/server/endpoint";
import { now, view } from "./contracts.ts";

export const Metafile = endpoint.get({
  id: "legacy.metafile",
  path: "/metafile",
  summary: "The esbuild metafile",
  description: now.metafile,
  ...view,
});
