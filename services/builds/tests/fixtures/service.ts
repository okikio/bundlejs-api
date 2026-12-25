import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import type { OutcomeType, PlanType } from "@bundle/builds/resources/builds";
import { create } from "@bundle/builds/handlers";
import { run } from "@bundle/builds/resources/bundler";
import { MemoryBuilds } from "@bundle/builds/resources/memory";
import { createEngines, type EngineSource, Esbuild } from "@bundle/core";
import { Rolldown } from "@bundle/core/engine/rolldown";
import { createCompilers } from "@bundle/core/compilers";
import { inWorker } from "@bundle/core/compilers/worker";
import * as rolldown from "rolldown";

/** The real service and engine, with a cache that the test chooses. `execute` replaces the engine. */
export function open(cache: FetchCache, { wait = 30_000, execute, engines: names = ["esbuild", "rolldown"], sources = [] }: { wait?: number; engines?: string[]; sources?: EngineSource[]; execute?: (plan: PlanType) => Promise<OutcomeType> } = {}) {
  const esbuild = new Esbuild();
  const ready = [esbuild, new Rolldown(rolldown, { css: esbuild })].filter(({ name }) => names.includes(name));
  const engines = createEngines(ready, { sources });
  const compilers = createCompilers({ engine: ready.at(-1)!, cache, starter: inWorker() });
  const builds = new MemoryBuilds(execute ?? ((plan) => run(plan, { engines, cache, compilers })));
  const service = create({ builds, engines, cache, wait });
  const send = (path: string, init?: RequestInit) => service.fetch(new Request(`https://builds.internal${path}`, init));
  return {
    fetch: (request: Request) => service.fetch(request),
    get: (path: string) => send(path),
    post: (body: unknown) => send("/v1/builds", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    async [Symbol.asyncDispose]() {
      await service[Symbol.asyncDispose]();
      await engines[Symbol.asyncDispose]();
      await esbuild[Symbol.asyncDispose]();
    },
  };
}
