/**
 * The API from before `/v1`, in one service. It gets no new features, and removing it means removing this folder.
 *
 * `/v1` services never import from here.
 */
import * as endpoint from "@okikio/server/endpoint";
import * as service from "@okikio/server/service";
import * as contracts from "./endpoints/endpoint.definitions.ts";

/** Every old route. An import starts nothing. */
export const Definition = service.define({
  id: "bundlejs.legacy",
  path: "/",
  endpoints: [
    endpoint.group(contracts.bundle.Definition),
    endpoint.group(contracts.cache.Definition),
    endpoint.group(contracts.site.Definition),
  ],
});
