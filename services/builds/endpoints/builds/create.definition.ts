import * as endpoint from "@okikio/server/endpoint";
import * as schema from "@okikio/schema";
import { started } from "./contracts.ts";

/** npm package with an optional range and subpath: `react@19`, `date-fns@4/addDays`. `jsr:` selects JSR. */
export const SpecifierSchema = schema.string({
  pattern: /^(jsr:)?(@[\w.-]+\/)?[\w.-]+(@[\w.^~<>=*|-]+)?(\/[\w.@/-]+)?$/u,
  maxLength: 300,
});

/** Name of an export. `default` is a name too. */
const ExportSchema = schema.string({ pattern: /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u, maxLength: 200 });

const PackageSchema = schema.object({
  name: SpecifierSchema,
  /** Exports to keep. All of them, when absent. */
  exports: schema.optional(schema.array(ExportSchema, { minLength: 1, maxLength: 200 })),
});

/** The only defaults of `/v1`. To change one, make a new API version, because it changes the size of every build. */
export const OptionsSchema = schema.object({
  /** rolldown often gives a smaller file, and cannot bundle CSS. */
  engine: schema.defaults(schema.oneOf(["esbuild", "rolldown"]), () => "esbuild" as const),
  format: schema.defaults(schema.oneOf(["esm", "cjs", "iife"]), () => "esm" as const),
  platform: schema.defaults(schema.oneOf(["browser", "node", "neutral"]), () => "browser" as const),
  minify: schema.defaults(schema.boolean(), () => true),
  /** Oldest JavaScript version or browser that must run the output. */
  target: schema.defaults(
    schema.string({ pattern: /^(esnext|es\d{4}|(chrome|deno|edge|firefox|ios|node|opera|safari)[\d.]+)$/u }),
    () => "esnext",
  ),
  /** Packages to leave out of the output. */
  external: schema.defaults(schema.array(SpecifierSchema, { maxLength: 100 }), () => []),
  compression: schema.defaults(schema.oneOf(["gzip", "brotli", "zstd", "lz4"]), () => "gzip" as const),
});

const AllOptionsSchema = schema.defaults(OptionsSchema, () => ({}));

/** Packages or source code. Never both, because the build would have to ignore one. */
export const RequestSchema = schema.union([
  schema.object({
    /** Each package needs at least one registry request, so the list is short. */
    packages: schema.array(PackageSchema, { minLength: 1, maxLength: 20 }),
    options: AllOptionsSchema,
  }),
  schema.object({ source: schema.string({ minLength: 1, maxLength: 1_000_000 }), options: AllOptionsSchema }),
]);

export const Create = endpoint.post({
  id: "builds.create",
  path: "/",
  summary: "Build packages or source code",
  tags: ["builds"],
  json: RequestSchema,
  ...started,
});
