import * as endpoint from "@okikio/server/endpoint";
import { view } from "#/endpoints/bundle/contracts.ts";

export const Skip = endpoint.get({
  id: "legacy.no-cache",
  path: "/no-cache",
  summary: "Build again and save the new result",
  ...view,
});
