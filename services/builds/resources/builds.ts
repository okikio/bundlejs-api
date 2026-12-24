/** What the endpoints need from a host: a place that runs a build once and remembers how it ended. */
import type * as schema from "@okikio/schema";
import type { ModuleSchema } from "#/endpoints/builds/modules.definition.ts";
import type { WarningSchema } from "#/endpoints/builds/warnings.definition.ts";
import type { OptionsSchema } from "#/endpoints/builds/create.definition.ts";

type TextMap = Readonly<Record<string, string>>;
type ParsedType = schema.Output<typeof OptionsSchema>;
/** The options of a request, with every default filled in. The engine is apart, with its exact version. */
export type OptionsType = Omit<ParsedType, "engine" | "alias" | "define" | "registries"> & { readonly alias: TextMap; readonly define: TextMap; readonly registries: TextMap };
export type ModuleType = schema.Output<typeof ModuleSchema>;
export type WarningType = schema.Output<typeof WarningSchema>;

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
  /** Each output file with its size, also source maps. */
  readonly files: readonly { readonly path: string; readonly bytes: number }[];
  /** Milliseconds in the engine. */
  readonly duration: number;
  /** What npm would put on disk. Packages from JSR and URLs have no size there. */
  readonly install: { readonly bytes: number; readonly packages: readonly { readonly package: string; readonly bytes: number }[] };
  /** Number of warnings. */
  readonly warnings: number;
}

/** Files of a finished build. They can be large, so a host saves them apart from the state. */
export interface ArtifactsType {
  /** The bundled JavaScript. */
  readonly output: string;
  /** Every output file by path, also the JavaScript. */
  readonly files: Readonly<Record<string, Uint8Array<ArrayBuffer>>>;
  /** What is in it, largest first. */
  readonly modules: readonly ModuleType[];
  readonly warnings: readonly WarningType[];
  /** Inputs, outputs and imports, in the format of esbuild. Nothing here reads it, so it has no type. */
  readonly metafile: unknown;
  /** The same as a report for people. */
  readonly analysis: string;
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
  | { readonly state: "done"; readonly result: ResultType; readonly artifacts: ArtifactsType }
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
  /** Get one file of a finished build. */
  read<Name extends keyof ArtifactsType>(id: string, name: Name): Promise<ArtifactsType[Name] | undefined>;
}
