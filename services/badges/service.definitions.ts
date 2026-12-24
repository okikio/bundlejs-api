import * as endpoint from "@okikio/server/endpoint";
import * as service from "@okikio/server/service";
import * as contracts from "./endpoints/endpoint.definitions.ts";

/** Every route of the badges service. An import starts nothing. */
export const Definition = service.define({
  id: "bundlejs.badges",
  path: "/",
  endpoints: [endpoint.group(contracts.badges.Definition)],
});
