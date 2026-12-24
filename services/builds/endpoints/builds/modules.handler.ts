import type { Builds } from "#/resources/builds.ts";
import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import { FILE_CACHE, NotFound } from "./contracts.ts";
import { List, Modules } from "./modules.definition.ts";

export function bind(builds: Builds) {
  return endpoint.handler(List, async ({ input }) => {
    const { id } = input.param;
    const modules = await builds.read(id, "modules");
    if (!modules) return problem.create(NotFound);
    return response.create(Modules, { id, modules: [...modules] }, { headers: { "cache-control": FILE_CACHE } });
  });
}
