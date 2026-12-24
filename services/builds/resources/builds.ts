/** What the endpoints need from a host: a place that runs a build once and remembers how it ended. */
import type * as schema from "@okikio/schema";
import type { ModuleSchema } from "#/endpoints/builds/modules.definition.ts";
import type { OptionsSchema } from "#/endpoints/builds/create.definition.ts";

export type OptionsType = schema.Output<typeof OptionsSchema>;
export type ModuleType = schema.Output<typeof ModuleSchema>;

/** One exact build. Everything that can change the output is in here, and `id` is the hash of it. */
export interface PlanType {
  readonly id: string;
  /** Source files by path. */
  readonly files: Readonly<Record<string, string>>;
  readonly entry: string;
  /** Packages that the request named, with exact versions. */
  readonly packages: readonly string[];
  /** The same packages as `{ name: version }`. Dependencies share these copies, as with npm. */
  readonly installed: Readonly<Record<string, string>>;
  readonly engine: { readonly name: string; readonly version: string };
  readonly options: OptionsType;
}

export interface ResultType {
  readonly size: { readonly raw: number; readonly compressed: number; readonly compression: string };
  /** Milliseconds in the engine. */
  readonly duration: number;
  readonly warnings: readonly string[];
}

/** State of a build. It is plain JSON, so that a host can save it. */
export type JobType =
  & { readonly plan: PlanType }
  & (
    | { readonly state: "running" }
    | { readonly state: "done"; readonly result: ResultType }
    | { readonly state: "failed"; readonly messages: readonly string[] }
  );

/** What the bundler returns for a plan. */
export type OutcomeType =
  | { readonly state: "done"; readonly result: ResultType; readonly output: string; readonly modules: readonly ModuleType[] }
  | { readonly state: "failed"; readonly messages: readonly string[] };

/** The only part of this service that depends on the platform. A server uses memory, Cloudflare a Durable Object. */
export interface Builds {
  /**
   * Start the build, or join the one that runs. A saved result returns at once.
   *
   * Resolves when the build ends, or after `wait` milliseconds with the state `running`. The build then continues
   * without the caller. A build that failed runs again, because a registry can recover.
   */
  run(plan: PlanType, wait: number): Promise<JobType>;
  get(id: string): Promise<JobType | undefined>;
  /** The file of a finished build. */
  output(id: string): Promise<string | undefined>;
  /** What is in the file of a finished build, largest first. */
  modules(id: string): Promise<readonly ModuleType[] | undefined>;
}
