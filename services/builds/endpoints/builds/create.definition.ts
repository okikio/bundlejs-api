import * as endpoint from "@okikio/server/endpoint";
import * as schema from "@okikio/schema";
import { started } from "./contracts.ts";

/** A name that only a private network knows is refused, because a server could read a page that the client cannot. */
const HOST = String.raw`(?![^/:]*\.(?:internal|local|localhost|lan|arpa)(?:[/:]|$))(?:[a-z0-9-]+\.)+[a-z]{2,}`;

/** `https` only, with a public name. */
export const UrlSchema = schema.string({ pattern: new RegExp(`^https://${HOST}(?::\\d+)?(?:/[^\\s"'<>\\\\]*)?$`, "u"), maxLength: 2_000 });

/** npm package with an optional range and subpath: `react@19`, `date-fns@4/addDays`. A prefix chooses who sends it. */
const PACKAGE = String.raw`(?:(?:jsr|jsr\.registry|unpkg|esm|esm\.sh|jsdelivr|esm\.run|skypack|npm|npm\.registry):)?(?:@[\w-][\w.-]*/)?[\w-][\w.-]*(?:@[\w.^~<>=*|+-]+)?(?:/[\w.@/-]+)?`;
/** One file in a repository: `github:lukeed/clsx/master/src/index.js`. */
const FILE = String.raw`(?:github|jsdelivr\.gh|deno):[\w-][\w.-]*(?:[@/][\w.@/+-]+)?`;

/** A package, a file in a repository, or any public `https` URL. */
export const SpecifierSchema = schema.union([
  schema.string({ pattern: new RegExp(`^(?:${PACKAGE}|${FILE})$`, "u"), maxLength: 300 }),
  UrlSchema,
]);

/** Who sends the files of npm packages. `npm` reads tarballs from the registry, with the fewest requests. */
const CdnSchema = schema.union([
  schema.oneOf(["unpkg", "esm.sh", "jsdelivr", "skypack", "npm"]),
  UrlSchema,
]);

/**
 * `rolldown` or `esbuild`, in the newest version that the server has. `esbuild@0.25` chooses another version, and
 * `GET /v1/engines` lists them.
 *
 * rolldown is the default, because it often gives a smaller file. The old API stays on esbuild, so its sizes do not
 * change. esbuild bundles the CSS for both.
 */
export const EngineNameSchema = schema.string({ pattern: /^(esbuild|rolldown)(@[\w.^~<>=-]+)?$/u, maxLength: 60 });

/**
 * Where the output runs. It chooses the files of each package, and which built-in modules stay imports.
 *
 * `react-native` is iOS. `workerd` is Cloudflare Workers, with the flag `nodejs_compat`. `edge-light` is the Edge Runtime of Vercel.
 */
export const RuntimeSchema = schema.oneOf(["browser", "node", "deno", "bun", "workerd", "edge-light", "react-native", "react-native-android", "electron", "neutral"]);

const NameSchema = schema.string({ minLength: 1, maxLength: 200 });

/** Name of an export. `default` is a name too. */
const ExportSchema = schema.string({ pattern: /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u, maxLength: 200 });

const PackageSchema = schema.object({
  name: SpecifierSchema,
  /** Exports to keep. All of them, when absent. */
  exports: schema.optional(schema.array(ExportSchema, { minLength: 1, maxLength: 200 })),
});

/** The only defaults of `/v1`. To change one, make a new API version, because it changes the size of every build. */
/** `/src/App.svelte`. No `..`, because each file has one name. */
const PathSchema = schema.string({ pattern: /^(?:\/(?!\.\.?(?:\/|$))[\w@.[\]()+ -]+)+$/u, maxLength: 300 });

/** A compiler that the project brings: a package, or a file of the project. */
const CompilerSchema = schema.object({
  /** Which files it reads, as a glob from the root: `**\/*.graphql`. */
  files: schema.string({ minLength: 1, maxLength: 300 }),
  use: schema.union([PathSchema, SpecifierSchema]),
  /** What `use` has: a function, or a plugin that exists already. */
  as: schema.defaults(schema.oneOf(["compiler", "babel", "babel-preset", "rollup"]), () => "compiler" as const),
  name: schema.defaults(NameSchema, () => "default"),
  options: schema.optional(schema.json()),
  /** How to read the result. With it, no other compiler reads the file. */
  loader: schema.optional(schema.oneOf(["js", "jsx", "ts", "tsx", "css", "local-css", "json", "text"])),
  /** Let the compiler run files with `load()`: the file itself, or the files that a glob names. */
  run: schema.defaults(schema.union([schema.boolean(), schema.string()]), () => false),
});

export const OptionsSchema = schema.object({
  engine: schema.defaults(EngineNameSchema, () => "rolldown"),
  format: schema.defaults(schema.oneOf(["esm", "cjs", "iife"]), () => "esm" as const),
  runtime: schema.defaults(RuntimeSchema, () => "browser" as const),
  minify: schema.defaults(schema.boolean(), () => true),
  /** Oldest JavaScript version or browser that must run the output. */
  target: schema.defaults(
    schema.string({ pattern: /^(esnext|es\d{4}|(chrome|deno|edge|firefox|ios|node|opera|safari)[\d.]+)$/u }),
    () => "esnext",
  ),
  /** The runtime chooses the default: `npm` for React Native, and `unpkg` for the others. */
  cdn: schema.optional(CdnSchema),
  /** Another npm registry. It must be public, because a build is saved and must not contain a token. */
  registry: schema.optional(UrlSchema),
  /** Registry for each scope: `{ "@jsr": "https://npm.jsr.io" }`. */
  registries: schema.defaults(schema.record(schema.string({ pattern: /^@[\w.-]+$/u }), UrlSchema), () => ({})),
  /** Replace one package with another: `{ "react": "preact/compat" }`. */
  alias: schema.defaults(schema.record(NameSchema, SpecifierSchema), () => ({})),
  /** Replace a global name with a JavaScript expression: `{ "__DEV__": "false" }`. */
  define: schema.defaults(schema.record(NameSchema, schema.string({ maxLength: 10_000 })), () => ({})),
  /** Replace the built-in modules and globals of Node that the runtime does not have, such as `fs` in a browser. */
  polyfill: schema.defaults(schema.boolean(), () => false),
  /** The runtime chooses the default: `automatic` for React Native, and `transform` for the others. */
  jsx: schema.optional(schema.oneOf(["transform", "automatic", "preserve"])),
  /** Package that has the JSX functions, for `automatic`. */
  jsxImportSource: schema.defaults(NameSchema, () => "react"),
  /** Add a source map to the files of the build. It is not part of the size. */
  sourcemap: schema.defaults(schema.boolean(), () => false),
  /** Packages to leave out of the output. */
  external: schema.defaults(schema.array(SpecifierSchema, { maxLength: 100 }), () => []),
  compression: schema.defaults(schema.oneOf(["gzip", "brotli", "zstd", "lz4"]), () => "gzip" as const),
  /** How hard to compress, for brotli (default 6) and zstd (default 3). gzip and lz4 have one level. */
  quality: schema.optional(schema.number({ integer: true, minimum: 1, maximum: 11 })),
  /** Let React Compiler change the components. */
  reactCompiler: schema.defaults(schema.boolean(), () => false),
  /** Compilers of your own, in the order in which they run. A server can refuse them. */
  compilers: schema.defaults(schema.array(CompilerSchema, { maxLength: 10 }), () => []),
});

const AllOptionsSchema = schema.defaults(OptionsSchema, () => ({}));

/** Packages, source code, or files. Never two of them, because the build would have to ignore one. */
export const RequestSchema = schema.union([
  schema.object({
    /** Each package needs at least one registry request, so the list is short. */
    packages: schema.array(PackageSchema, { minLength: 1, maxLength: 20 }),
    options: AllOptionsSchema,
  }),
  schema.object({ source: schema.string({ minLength: 1, maxLength: 1_000_000 }), options: AllOptionsSchema }),
  schema.object({
    /** A project, as text by path: `{ "/index.tsx": "…", "/App.svelte": "…" }`. */
    files: schema.record(PathSchema, schema.string({ maxLength: 1_000_000 })),
    /** The file that the build starts with. */
    entry: schema.defaults(PathSchema, () => "/index.tsx"),
    options: AllOptionsSchema,
  }),
]);

export const Create = endpoint.post({
  id: "builds.create",
  path: "/",
  summary: "Build packages or source code",
  tags: ["builds"],
  json: RequestSchema,
  ...started,
});
