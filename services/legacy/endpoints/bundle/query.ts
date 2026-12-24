/** The query parameters of the old API. They never change again. */
import * as endpoint from "@okikio/server/endpoint";
import * as schema from "@okikio/schema";

/** Old clients repeat parameters. The first one counts, as with `URLSearchParams.get()`. */
const FirstSchema = schema.optional(
  schema.transform(
    schema.union([schema.string(), schema.array(schema.string(), { minLength: 1 })]),
    (value) => typeof value === "string" ? value : value[0]!,
  ),
);

export const QuerySchema = schema.object({
  // What to build
  q: FirstSchema,
  query: FirstSchema,
  treeshake: FirstSchema,
  share: FirstSchema,
  text: FirstSchema,
  // How to build it
  config: FirstSchema,
  minify: FirstSchema,
  pretty: FirstSchema,
  sourcemap: FirstSchema,
  format: FirstSchema,
  cdn: FirstSchema,
  registry: FirstSchema,
  polyfill: FirstSchema,
  tsx: FirstSchema,
  jsx: FirstSchema,
  // What to return. The first match wins, in this order.
  docs: FirstSchema,
  badge: FirstSchema,
  "badge-style": FirstSchema,
  "badge-raster": FirstSchema,
  png: FirstSchema,
  file: FirstSchema,
  analysis: FirstSchema,
  analyze: FirstSchema,
  metafile: FirstSchema,
  warnings: FirstSchema,
  warning: FirstSchema,
  raw: FirstSchema,
}, { unknownKeys: "strip" });

/** A `share` link holds whole source files, so the default limit of 8 KB for one value is too small. */
export const query = endpoint.input(QuerySchema, { parsing: { maximumQueryValueLength: 256 * 1024 } });
