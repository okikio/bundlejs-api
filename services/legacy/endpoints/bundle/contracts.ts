/** Every reply that an old build URL can have. `/file?badge` is a badge, so each endpoint declares all of them. */
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { query } from "./query.ts";

const PairSchema = schema.tuple([schema.string(), schema.string()]);

export const SummarySchema = schema.object({
  query: schema.string(),
  rawQuery: schema.string(),
  /** Present when the build has exactly one package. */
  version: schema.optional(schema.string()),
  versions: schema.optional(schema.array(schema.string())),
  modules: schema.optional(schema.array(PairSchema)),
  config: schema.unknown(),
  input: schema.string(),
  size: schema.object({
    type: schema.string(),
    rawUncompressedSize: schema.number(),
    uncompressedSize: schema.string(),
    rawCompressedSize: schema.number(),
    compressedSize: schema.string(),
    size: schema.string(),
  }),
  installSize: schema.optional(schema.object({ total: schema.string(), packages: schema.array(PairSchema) })),
  time: schema.string(),
  rawTime: schema.number(),
  // Help for a visitor who opens the API without a query
  docs: schema.optional(schema.unknown()),
  examples: schema.optional(schema.unknown()),
  basics: schema.optional(schema.unknown()),
  // Only in `/raw`
  warnings: schema.optional(schema.unknown()),
  metafile: schema.optional(schema.unknown()),
});

export const Data = response.ok(SummarySchema, {
  id: "legacy.data",
  description: "Sizes and versions. `/raw` adds the warnings and the metafile, and `/metafile` returns only the metafile.",
});
export const Script = response.ok(schema.string(), {
  id: "legacy.script",
  description: "The bundled JavaScript.",
  contentType: "text/javascript",
});
export const Image = response.ok(schema.string(), {
  id: "legacy.image",
  description: "The size as an SVG image.",
  contentType: "image/svg+xml",
});
export const Pixels = response.stream(schema.unknown(), {
  id: "legacy.pixels",
  description: "The size as a PNG image.",
  contentType: "image/png",
});
export const Page = response.html({ id: "legacy.page", description: "The analysis or the warnings." });
export const Docs = response.redirect(302, { id: "legacy.docs", description: "`?docs` opens the documentation." });

/** A build error is an HTML page. No problem type can say that, so handlers return a raw response. */
export const view = {
  tags: ["legacy"],
  query,
  responses: [Data, Script, Image, Pixels, Page, Docs],
  rawResponse: true,
  deprecated: true,
} as const;

/** What to use now. The OpenAPI document shows it with each old URL. */
export const now = {
  build: "Use `GET /v1/builds?q=`.",
  output: "Use `GET /v1/builds?q=`, then `links.output`.",
  warnings: "Use `GET /v1/builds?q=`, then `links.warnings`.",
  metafile: "Use `GET /v1/builds?q=`, then `links.metafile`.",
  analysis: "Use `GET /v1/builds?q=`, then `links.analysis`, or `links.modules` for JSON.",
  badge: "Use `GET /v1/badge?q=`.",
} as const;
