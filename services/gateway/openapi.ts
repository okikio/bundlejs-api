/** The OpenAPI document, made from the definitions of the services. No copy exists in git, so it cannot be out of date. */
import { Clear } from "@bundle/legacy/endpoints/cache";
import type * as gateway from "@okikio/server/gateway";
import { openapi } from "@okikio/server/gateway/openapi";

export function describe(compiled: gateway.CompiledGateway) {
  return openapi(compiled, {
    title: "bundlejs",
    version: "1",
    servers: [{ url: "https://deno.bundlejs.com" }],
    // Icons and crawler files are not part of the API
    includeInternal: false,
    security: {
      schemes: { administrator: { type: "http", scheme: "bearer" } },
      operation: (route) => route.endpointId === Clear.id ? [{ administrator: [] }] : [],
    },
  });
}
