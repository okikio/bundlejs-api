import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import type { OutcomeType, PlanType } from "@bundle/builds/resources/builds";
import { create } from "@bundle/builds/handlers";
import { run } from "@bundle/builds/resources/bundler";
import { MemoryBuilds } from "@bundle/builds/resources/memory";
import { Esbuild } from "@bundle/core";

/** The real service and engine, with a cache that the test chooses. `execute` replaces the engine. */
export function open(cache: FetchCache, { wait = 30_000, execute }: { wait?: number; execute?: (plan: PlanType) => Promise<OutcomeType> } = {}) {
  const engine = new Esbuild();
  const builds = new MemoryBuilds(execute ?? ((plan) => run(plan, { engine, cache })));
  const service = create({ builds, engine, cache, wait });
  const send = (path: string, init?: RequestInit) => service.fetch(new Request(`https://builds.internal${path}`, init));
  return {
    fetch: (request: Request) => service.fetch(request),
    get: (path: string) => send(path),
    post: (body: unknown) => send("/v1/builds", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    async [Symbol.asyncDispose]() {
      await service[Symbol.asyncDispose]();
      await engine[Symbol.asyncDispose]();
    },
  };
}
