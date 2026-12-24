import * as endpoint from "@okikio/server/endpoint";
import { view } from "#/endpoints/bundle/contracts.ts";

export const Refresh = endpoint.get({
  id: "legacy.clear-cache",
  path: "/clear-cache",
  summary: "The same as `/no-cache`",
  ...view,
});
