import * as schema from "@okikio/schema";

/** Longest source text that a build accepts, in characters. */
const MAX_SOURCE = 1_000_000;

/** Most packages in one build. Each one costs at least one registry request. */
const MAX_PACKAGES = 20;

/** npm package with an optional range and subpath, such as `react@19` or `date-fns@4/addDays`. A `jsr:` prefix selects JSR. */
const SpecifierSchema = schema.string({ pattern: /^(jsr:)?(@[\w.-]+\/)?[\w.-]+(@[\w.^~<>=*|-]+)?(\/[\w.@/-]+)?$/u, maxLength: 300 });

/** Name of an export. `default` is a name too. */
const ExportSchema = schema.string({ pattern: /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u, maxLength: 200 });

const PackageSchema = schema.object({
  /** Package to bundle. A range is resolved to one version, and the reply names it. */
  name: SpecifierSchema,
  /** Exports to keep. All of them, when absent. */
  exports: schema.optional(schema.array(ExportSchema, { minLength: 1, maxLength: 200 })),
});

/** Settings with a fixed default in `/v1`. A new default needs a new API version. */
export const OptionsSchema = schema.object({
  engine: schema.defaults(schema.oneOf(["esbuild"]), () => "esbuild" as const),
  format: schema.defaults(schema.oneOf(["esm", "cjs", "iife"]), () => "esm" as const),
  platform: schema.defaults(schema.oneOf(["browser", "node", "neutral"]), () => "browser" as const),
  minify: schema.defaults(schema.boolean(), () => true),
  /** Oldest JavaScript version or browser that must run the output. */
  target: schema.defaults(schema.string({ pattern: /^(esnext|es\d{4}|(chrome|deno|edge|firefox|ios|node|opera|safari)[\d.]+)$/u }), () => "esnext"),
  /** Packages to leave out of the output. */
  external: schema.defaults(schema.array(SpecifierSchema, { maxLength: 100 }), () => []),
  /** Method for the compressed size. */
  compression: schema.defaults(schema.oneOf(["gzip", "brotli", "zstd", "lz4"]), () => "gzip" as const),
});
export type OptionsType = schema.Output<typeof OptionsSchema>;

const AllOptionsSchema = schema.defaults(OptionsSchema, () => ({}));

/** A build of packages, or a build of source code. Never both, because one of them would be ignored. */
export const BuildRequestSchema = schema.union([
  schema.object({ packages: schema.array(PackageSchema, { minLength: 1, maxLength: MAX_PACKAGES }), options: AllOptionsSchema }),
  schema.object({ source: schema.string({ minLength: 1, maxLength: MAX_SOURCE }), options: AllOptionsSchema }),
]);
export type BuildRequestType = schema.Output<typeof BuildRequestSchema>;

const link = {
  /** One or more packages, such as `react,react-dom@19/client`. */
  q: schema.string({ minLength: 1, maxLength: 2_000 }),
  /** Exports to keep. Only valid with one package. */
  exports: schema.optional(schema.string({ minLength: 1, maxLength: 4_000 })),
  engine: schema.optional(schema.string()),
  format: schema.optional(schema.string()),
  platform: schema.optional(schema.string()),
  minify: schema.optional(schema.oneOf(["true", "false"])),
  target: schema.optional(schema.string()),
  external: schema.optional(schema.string()),
  compression: schema.optional(schema.string()),
};

/** Query for a build in a link. Values are text, so lists use commas. */
export const BundleQuerySchema = schema.object(link);
export type BundleQueryType = schema.Output<typeof BundleQuerySchema>;

/** Query for a badge. It takes the same build as {@link BundleQuerySchema}. */
export const BadgeQuerySchema = schema.object({
  ...link,
  /** Text on the left. */
  label: schema.defaults(schema.string({ minLength: 1, maxLength: 60 }), () => "bundlejs"),
  /** Size to show: after compression, or before it. */
  size: schema.defaults(schema.oneOf(["compressed", "raw"]), () => "compressed" as const),
});

export const IdSchema = schema.string({ pattern: /^[0-9a-f]{64}$/u });

const EngineSchema = schema.object({ name: schema.string(), version: schema.string() });

/** Sizes in bytes. A client formats them. */
const SizeSchema = schema.object({
  raw: schema.number({ integer: true, minimum: 0 }),
  compressed: schema.number({ integer: true, minimum: 0 }),
  compression: schema.string(),
});

const LinksSchema = schema.object({ self: schema.string(), output: schema.string(), modules: schema.string() });

const about = {
  id: IdSchema,
  engine: EngineSchema,
  /** Packages with the exact version that the build used. */
  packages: schema.array(schema.string()),
  links: LinksSchema,
};

/** Build that has finished. The same ID always describes the same request. */
export const BuildSchema = schema.object({
  ...about,
  state: schema.literal("done"),
  size: SizeSchema,
  /** Time that the engine needed, in milliseconds. */
  duration: schema.number({ minimum: 0 }),
  warnings: schema.array(schema.string()),
});
export type BuildType = schema.Output<typeof BuildSchema>;

/** Build that has not finished. */
export const PendingSchema = schema.object({ ...about, state: schema.literal("running") });

/** Build that ended with an error in the source or in a package. */
export const FailedSchema = schema.object({ ...about, state: schema.literal("failed"), messages: schema.array(schema.string()) });

/** Everything that a client can learn about a build. */
export const StatusSchema = schema.union([BuildSchema, PendingSchema, FailedSchema]);
export type StatusType = schema.Output<typeof StatusSchema>;

const ModuleSchema = schema.object({
  /** Package with its version. Absent for the source of the request. */
  package: schema.optional(schema.string()),
  /** Path in the package. */
  path: schema.string(),
  /** Size of the code from this module in the output, before compression. */
  bytes: schema.number({ integer: true, minimum: 1 }),
});
export type ModuleType = schema.Output<typeof ModuleSchema>;

/** What a bundle consists of, largest module first. */
export const ModulesSchema = schema.object({ id: IdSchema, modules: schema.array(ModuleSchema) });

export const EnginesSchema = schema.object({ engines: schema.array(EngineSchema) });
