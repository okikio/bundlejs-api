import type { Host } from "./builds/handler.ts";
import * as service from "@okikio/server/service";
import { Definition } from "../service.definitions.ts";
import * as builds from "./builds/handler.ts";
import * as engines from "./engines/handler.ts";

export type { Host } from "./builds/handler.ts";

/**
 * The service as a `fetch` function.
 *
 * Await its disposal after the last response. It does not close what it borrows.
 *
 * @example
 * ```ts
 * await using engine = new Esbuild();
 * const cache = new FetchCache();
 * const builds = new MemoryBuilds((plan) => run(plan, { engine, cache }));
 * await using service = create({ builds, engine, cache, wait: 10_000 });
 * const reply = await service.fetch(new Request("https://builds.internal/v1/builds?q=react"));
 * ```
 */
export function create(host: Host) {
  const implementation = service.implement(Definition, {
    endpoints: [...builds.bind(host), ...engines.bind(host.engine)],
  });
  return service.create(service.compile(implementation), { host: {} });
}
