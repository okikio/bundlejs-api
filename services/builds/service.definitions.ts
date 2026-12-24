import * as endpoint from "@okikio/server/endpoint";
import * as service from "@okikio/server/service";
import * as contracts from "./endpoints/endpoint.definitions.ts";

/** Every route of the builds service. An import starts nothing. */
export const Definition = service.define({
  id: "bundlejs.builds",
  path: "/",
  endpoints: [
    endpoint.group(contracts.builds.Definition),
    endpoint.group(contracts.engines.Definition),
  ],
});
