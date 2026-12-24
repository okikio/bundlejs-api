import type { Host } from "./packages/handler.ts";
import * as service from "@okikio/server/service";
import { Definition } from "../service.definitions.ts";
import * as packages from "./packages/handler.ts";

export type { Host } from "./packages/handler.ts";

/**
 * The service as a `fetch` function. Await its disposal after the last response.
 *
 * @example
 * ```ts
 * await using packages = create({ cache: new FetchCache() });
 * const reply = await packages.fetch(new Request("https://packages.internal/v1/packages/react/19"));
 * ```
 */
export function create(host: Host) {
  return service.create(service.compile(service.implement(Definition, { endpoints: packages.bind(host) })), { host: {} });
}
