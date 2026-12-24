/** Shapes and problems that more than one build operation uses. */
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";

/** Hash of the request with exact versions. Two clients with the same request share one build. */
export const IdSchema = schema.string({ pattern: /^[0-9a-f]{64}$/u });
export const ParametersSchema = schema.object({ id: IdSchema });

export const BytesSchema = schema.number({ integer: true, minimum: 0 });
export const EngineSchema = schema.object({ name: schema.string(), version: schema.string() });

const about = {
  id: IdSchema,
  engine: EngineSchema,
  /** Packages with the exact versions that the build used. */
  packages: schema.array(schema.string()),
  links: schema.object({
    self: schema.string(),
    output: schema.string(),
    modules: schema.string(),
    warnings: schema.string(),
    analysis: schema.string(),
    metafile: schema.string(),
    source: schema.string(),
  }),
};

/** A finished build. */
export const BuildSchema = schema.object({
  ...about,
  state: schema.literal("done"),
  /** In bytes, so that a client can choose the unit. */
  size: schema.object({ raw: BytesSchema, compressed: BytesSchema, compression: schema.string() }),
  /** Each file with its size. `/v1/builds/{id}/files/{path}` has its content. A source map does not count in `size`. */
  files: schema.array(schema.object({ path: schema.string(), bytes: BytesSchema })),
  /** What npm would put on disk, largest package first. Packages from JSR and URLs have no size there. */
  install: schema.object({
    bytes: BytesSchema,
    packages: schema.array(schema.object({ package: schema.string(), bytes: BytesSchema })),
  }),
  /** Milliseconds in the engine. */
  duration: schema.number({ minimum: 0 }),
  /** Number of warnings. `links.warnings` has them. */
  warnings: schema.number({ integer: true, minimum: 0 }),
});

/** A build that still runs. */
export const RunningSchema = schema.object({ ...about, state: schema.literal("running") });

/** A build that ended with an error in the source or in a package. */
export const FailedSchema = schema.object({
  ...about,
  state: schema.literal("failed"),
  messages: schema.array(schema.string()),
});

export const Build = response.ok(BuildSchema, { id: "build.done", description: "The build is finished." });
export const Running = response.accepted(RunningSchema, {
  id: "build.running",
  description: "The build still runs. Read `links.self` to follow it.",
});

/** Clients compare `type`, so a `type` never changes. */
export const type = problem.namespace("https://bundlejs.com/problems/");

const ofPackage = { schema: schema.object({ package: schema.string() }) };

export const NotFound = problem.define({
  id: "build.not-found",
  type: type("build-not-found"),
  status: 404,
  title: "Build not found",
  description: "No saved build has this ID. Builds expire, so send the request again.",
});
export const Failed = problem.define({
  id: "build.failed",
  type: type("build-failed"),
  status: 422,
  title: "Build failed",
  description: "The source or a package has an error. The same request fails again.",
  extensions: { schema: schema.object({ id: IdSchema, messages: schema.array(schema.string()) }) },
});
export const Conflict = problem.define({
  id: "package.conflict",
  type: type("package-conflict"),
  status: 422,
  title: "Packages do not fit together",
  description: "A package needs another version of a package in the request. npm refuses this too.",
  extensions: { schema: schema.object({ messages: schema.array(schema.string()) }) },
});
export const PackageNotFound = problem.define({
  id: "package.not-found",
  type: type("package-not-found"),
  status: 404,
  title: "Package not found",
  description: "The registry has no version of this package that matches.",
  extensions: ofPackage,
});
export const RegistryUnavailable = problem.define({
  id: "registry.unavailable",
  type: type("registry-unavailable"),
  status: 502,
  title: "Registry unavailable",
  description: "The package registry did not answer. The package can exist, so try again.",
  extensions: ofPackage,
});

export const EngineUnavailable = problem.define({
  id: "engine.unavailable",
  type: type("engine-unavailable"),
  status: 501,
  title: "Engine unavailable",
  description: "This server does not run that engine or version. `GET /v1/engines` lists the ones that it has.",
});

/** Cache time for a file. The result of an ID never changes while it is saved. */
export const FILE_CACHE = "public, max-age=86400";

/** How starting a build can end. */
export const started = {
  responses: [Build, Running],
  problems: [Failed, Conflict, PackageNotFound, EngineUnavailable, RegistryUnavailable],
} as const;
