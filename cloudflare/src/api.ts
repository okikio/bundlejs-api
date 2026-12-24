import type { Api, Builds } from "@bundle/api";
import type { Env } from "./types.ts";

import { Config, createApi } from "@bundle/api";
import { record } from "@okikio/env";
import { engine } from "./engine.ts";

/** {@link Builds} with one Durable Object for each build ID. */
class ObjectBuilds implements Builds {
  readonly #namespace: Env["BUNDLE_COORDINATOR"];

  constructor(namespace: Env["BUNDLE_COORDINATOR"]) {
    this.#namespace = namespace;
  }

  run: Builds["run"] = (plan, wait) => this.#object(plan.id).run(plan, wait);
  get: Builds["get"] = (id) => this.#object(id).get();
  output: Builds["output"] = (id) => this.#object(id).output();
  modules: Builds["modules"] = (id) => this.#object(id).modules();
  delete: Builds["delete"] = (id) => this.#object(id).delete();

  #object(id: string) {
    return this.#namespace.get(this.#namespace.idFromName(id));
  }
}

/** Connect `/v1` to the bindings of this Worker. */
export async function openApi(env: Env): Promise<Api> {
  const { ADMIN_TOKEN, BUILD_WAIT_MS } = env;
  const config = await Config.parse(record({ ADMIN_TOKEN, BUILD_WAIT_MS }));
  return createApi({ engine, builds: new ObjectBuilds(env.BUNDLE_COORDINATOR), config });
}
