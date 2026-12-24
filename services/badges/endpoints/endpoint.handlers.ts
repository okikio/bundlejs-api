import type { Host } from "./badges/handler.ts";
import * as service from "@okikio/server/service";
import { Definition } from "../service.definitions.ts";
import * as badges from "./badges/handler.ts";

export type { Host } from "./badges/handler.ts";

/**
 * The service as a `fetch` function. Await its disposal after the last response.
 *
 * @example
 * ```ts
 * const png = await createPng({ wasm, font });
 * await using badges = create({ builds: (request) => builds.fetch(request), png });
 * const image = await badges.fetch(new Request("https://badges.internal/v1/badge?q=react"));
 * ```
 */
export function create(host: Host) {
  return service.create(service.compile(service.implement(Definition, { endpoints: badges.bind(host) })), { host: {} });
}
