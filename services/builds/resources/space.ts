import type { Engine, Engines } from "@bundle/core";
import type { CompressionModules } from "@bundle/compress";
import type { Starter } from "@bundle/core/compilers/start";
import type { RegistriesType } from "@bundle/tenants/registries";
import type { Space } from "@bundle/tenants/spaces";
import type { Builds, OutcomeType, PlanType } from "./builds.ts";
import { type Compilers, createCompilers } from "@bundle/core/compilers";
import { createFetch } from "@bundle/tenants/registries";
import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { create } from "#/endpoints/endpoint.handlers.ts";
import { run } from "./bundler.ts";

/** What all tenants use together. None of it keeps something of a build. */
export interface SharedType {
  readonly engines: Engines;
  /** Compilers of bundlejs, such as Svelte. They are public code. */
  readonly compilers?: Compilers;
  readonly compressors?: CompressionModules;
  /** Sends requests to registries. @default fetch */
  readonly send?: typeof fetch;
  /** Where downloads stay. Each tenant gets a bucket with its own name. Without it, they stay in memory. */
  readonly storage?: CacheStorage;
  /** How long a request waits for its build, in milliseconds. */
  readonly wait: number;
}

export interface SpaceOptions {
  readonly tenant: string;
  readonly registries?: RegistriesType;
  /** Where the builds of this tenant are saved. They must be apart from the builds of others. */
  readonly builds: (execute: (plan: PlanType) => Promise<OutcomeType>) => Builds;
  /** Runs compilers that the tenant brings. Without it, a build with its own compiler fails. */
  readonly own?: { readonly engine: Engine; readonly starter: Starter };
}

/**
 * Open the builds service for one tenant, with its own downloads, builds and compilers.
 *
 * The service is the same as the public one. It only borrows other things, so no handler has to know about tenants.
 */
export function openSpace({ engines, compilers, compressors, send, storage, wait }: SharedType, { tenant, registries, builds: save, own }: SpaceOptions): Space {
  const cache = new FetchCache({ storage, name: `tenant:${tenant}`, fetch: createFetch({ tokens: registries?.tokens, send }) });
  const mine = own && createCompilers({ ...own, cache });
  const all = compilers && { compile: compilers.compile, open: mine?.open };
  const builds = save((plan) => run(plan, { engines, cache, compilers: all, compressors }));
  const service = create({ builds, engines, cache, wait, space: { id: tenant, registry: registries?.registry } });
  return {
    fetch: (request) => service.fetch(request),
    [Symbol.asyncDispose]: () => service[Symbol.asyncDispose](),
  };
}
