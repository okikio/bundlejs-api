import * as resource from "@okikio/capability/resource";

import type { ModuleType, OptionsType } from "../contract/schemas.ts";

export type { ModuleType } from "../contract/schemas.ts";

/** One exact build. Everything that can change the output is in here, and `id` is the hash of it. */
export interface PlanType {
  readonly id: string;
  /** Entry file for the engine. */
  readonly source: string;
  /** Packages that the request named, with exact versions. */
  readonly packages: readonly string[];
  readonly engine: { readonly name: string; readonly version: string };
  readonly options: OptionsType;
}

/** Facts about a finished build. */
export interface ResultType {
  readonly size: { readonly raw: number; readonly compressed: number; readonly compression: string };
  readonly duration: number;
  readonly warnings: readonly string[];
}

/** State of a build. A host saves this as JSON. */
export type JobType =
  & { readonly plan: PlanType }
  & (
    | { readonly state: "running" }
    | { readonly state: "done"; readonly result: ResultType }
    | { readonly state: "failed"; readonly messages: readonly string[] }
  );

/**
 * Runs each build once, and remembers how it ended.
 *
 * This is the only part of the API that depends on the platform. A server keeps
 * promises in memory, and Cloudflare uses one Durable Object for each ID.
 */
export interface Builds {
  /**
   * Start the build, or join the one that runs. Returns a saved result at once.
   *
   * Resolves when the build ends, or after `wait` milliseconds with the state
   * `running`. The build then continues without the caller. A build that failed
   * runs again, because a registry can recover.
   */
  run(plan: PlanType, wait: number): Promise<JobType>;
  get(id: string): Promise<JobType | undefined>;
  /** Get the bundled file of a finished build. */
  output(id: string): Promise<string | undefined>;
  /** List what is in the file of a finished build. */
  modules(id: string): Promise<readonly ModuleType[] | undefined>;
  delete(id: string): Promise<void>;
}

export const BuildsResource = resource.define<Builds>()({ id: "bundlejs.builds", description: "Runs builds and saves their results." });
