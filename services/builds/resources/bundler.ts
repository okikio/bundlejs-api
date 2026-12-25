import type { CompressConfig, CompressionModules } from "@bundle/compress";
import type { Engine, Engines, ESBUILD } from "@bundle/core";
import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import type { OutcomeType, PlanType, WarningType } from "./builds.ts";
import { type Compilers, noCompilers } from "@bundle/core/compilers";
import { compress } from "@bundle/compress";
import { build, setFile, useFileSystem } from "@bundle/core";
import { listModules, locate, type MountsType } from "./bundler/modules.ts";

/** Live parts that a host lends to each build. */
export interface Tools {
  /** Bundlers that this host runs. A request chooses one by name and version. */
  readonly engines: Engines;
  readonly cache: FetchCache;
  /**
   * Compilers for Svelte, Sass and other languages. They are code from npm, so give a server compilers that run apart
   * from it. Without them, files in these languages fail.
   */
  readonly compilers?: Compilers;
  /** Compiled compressors, for hosts that cannot compile WASM. */
  readonly compressors?: CompressionModules;
}

/** Extension for a file that is plain JavaScript. The core reads `.js` as TypeScript, which hides a missing export. */
export const STRICT = ".strict";

/** Build a plan. An error in the source is a result. Any other error is a fault, and throws. */
export function run(plan: PlanType, { engines, ...tools }: Tools): Promise<OutcomeType> {
  return engines.use(plan.engine, (engine) => bundle(plan, engine, tools));
}

async function bundle(plan: PlanType, engine: Engine, { cache, compilers = noCompilers, compressors }: Omit<Tools, "engines">): Promise<OutcomeType> {
  const { format, runtime, minify, target, external, define, jsx, jsxImportSource, sourcemap, cdn, registry, registries, alias, polyfill, compression, quality, reactCompiler, compilers: own } = plan.options;
  const files = await useFileSystem();
  for (const [path, content] of Object.entries(plan.files)) await setFile(files, path, content);

  const started = performance.now();
  try {
    await using built = await build({
      entryPoints: [plan.entry],
      installed: plan.installed,
      reactCompiler, compilers: own.map((compiler) => ({ ...compiler })),
      runtime, cdn, alias: { ...alias }, polyfill,
      registry: { registry, scopedRegistries: { ...registries } },
      esbuild: {
        format, minify, target: [target], external: [...external], define: { ...define }, jsx, jsxImportSource,
        sourcemap: sourcemap ? "external" : false,
        loader: { [STRICT]: "js" },
        logLevel: "silent",
        metafile: true,
      },
    }, { engine, files, cache, compilers });
    const duration = performance.now() - started;

    const outputs = built.outputs.map(({ path, contents }) => ({ path: path.replace(/^\//u, ""), contents: contents as Uint8Array<ArrayBuffer> }));
    const output = built.contents.find(({ path }) => path.endsWith(".js"));
    if (!output || !built.metafile) throw new Error("The engine returned no JavaScript or no metafile.");

    const size = await compress(built.contents.map(({ contents }) => contents), { type: compression, quality } as CompressConfig, compressors);
    const install = built.installSizes.map(([name, bytes]) => ({ package: name, bytes })).sort((a, b) => b.bytes - a.bytes);
    return {
      state: "done",
      artifacts: {
        output: output.text,
        files: Object.fromEntries(outputs.map(({ path, contents }) => [path, contents])),
        modules: listModules(built.metafile, built.mounts),
        warnings: built.warnings.map((warning) => toWarning(warning, built.mounts)),
        metafile: built.metafile,
        analysis: await engine.analyze(built.metafile, { color: false }),
      },
      result: {
        size: { raw: size.rawUncompressedSize, compressed: size.rawCompressedSize, compression },
        files: outputs.map(({ path, contents }) => ({ path, bytes: contents.length })),
        duration,
        install: { bytes: install.reduce((sum, { bytes }) => sum + bytes, 0), packages: install },
        warnings: built.warnings.length,
      },
    };
  } catch (error) {
    const { messages } = error as { messages?: string[] };
    if (!messages) throw error;
    return { state: "failed", messages };
  }
}

function toWarning({ text, location }: ESBUILD.Message, mounts: MountsType): WarningType {
  return { text, ...location ? { ...locate(location.file, mounts), line: location.line, column: location.column } : {} };
}
