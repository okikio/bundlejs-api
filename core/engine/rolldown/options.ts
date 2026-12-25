import type { InputOptions, OutputOptions } from "rolldown";
import type { BuildInputType } from "../engine.ts";

/** Options that do not change the output, or that `core` handles itself. */
const IGNORED = new Set(["plugins", "globals", "bundle", "outdir", "loader", "color", "logLevel", "logLimit", "resolveExtensions"]);

/** Options with a rolldown equivalent. {@link toRolldown} maps each of them. */
const SUPPORTED = new Set([
  "entryPoints", "define", "target", "platform", "external", "format", "globalName", "minify", "sourcemap",
  "treeShaking", "keepNames", "banner", "footer", "jsx", "jsxFactory", "jsxFragment", "jsxImportSource", "jsxDev",
  "splitting", "legalComments", "metafile", "alias",
]);

/** Settings that mean the same as leaving the option out. */
const isOff = (value: unknown) => value === undefined || value === false || (Array.isArray(value) && value.length === 0);

/**
 * Map esbuild options to rolldown.
 *
 * An option without an equivalent throws. To ignore it would return a bundle
 * that is not what the caller asked for, with nothing that says so.
 */
export function toRolldown(options: BuildInputType): { input: InputOptions; output: OutputOptions } {
  const unknown = Object.entries(options).filter(([name, value]) => !IGNORED.has(name) && !SUPPORTED.has(name) && !isOff(value));
  if (unknown.length) throw new Error(`rolldown does not support these options: ${unknown.map(([name]) => name).join(", ")}`);

  const { platform, target, define, globals, sourcemap, legalComments } = options;
  return {
    input: {
      input: toInput(options.entryPoints),
      platform,
      external: options.external,
      treeshake: options.treeShaking ?? true,
      transform: {
        define, target: toTarget(target), jsx: toJsx(options),
        inject: globals && Object.fromEntries(Object.entries(globals).map(([name, module]) => [name, [module, name]])),
      },
      experimental: {
        // Load only the re-exported modules that the build uses. `{ debounce }`
        // from lodash-es needs 19 files in place of 644.
        lazyBarrel: true,
        // Tell our plugins about `with { type: "bytes" }`
        importAttributes: true,
      },
      logLevel: "warn",
    },
    output: {
      format: options.format ?? "esm",
      name: options.globalName,
      minify: options.minify ?? false,
      keepNames: options.keepNames,
      sourcemap: sourcemap === "external" ? "hidden" : sourcemap === "linked" ? true : sourcemap === "both" ? "inline" : sourcemap,
      comments: { legal: legalComments !== "none" },
      banner: options.banner?.js,
      footer: options.footer?.js,
      codeSplitting: options.splitting ?? false,
      entryFileNames: "[name].js",
    },
  };
}

/** No runtime has decorators, and `esnext` would leave them in the output. The newest year does not. */
const NEWEST = "es2026";
function toTarget(target: BuildInputType["target"] = NEWEST): string | string[] {
  const known = (name: string) => name === "esnext" ? NEWEST : name;
  return typeof target === "string" ? known(target) : target.map(known);
}

function toInput(entries: BuildInputType["entryPoints"]): InputOptions["input"] {
  if (!Array.isArray(entries)) return entries;
  return Object.fromEntries(entries.map((entry) => typeof entry === "string" ? [entry.replace(/^\/|\.\w+$/g, ""), entry] : [entry.out, entry.in]));
}

function toJsx({ jsx, jsxFactory, jsxFragment, jsxImportSource, jsxDev }: BuildInputType) {
  if (jsx === "preserve") return "preserve";
  return {
    runtime: jsx === "automatic" ? "automatic" : "classic",
    pragma: jsxFactory,
    pragmaFrag: jsxFragment,
    importSource: jsxImportSource,
    development: jsxDev,
  } as const;
}
