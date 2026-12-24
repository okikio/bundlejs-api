import type { CompressionModules } from "@bundle/compress";
import type { Engine, ESBUILD } from "@bundle/core";
import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import type { OutcomeType, PlanType, WarningType } from "./builds.ts";
import { compress } from "@bundle/compress";
import { build, setFile, useFileSystem } from "@bundle/core";
import { listModules, locate } from "./bundler/modules.ts";

/** Live parts that a host lends to each build. */
export interface Tools {
  /** Bundlers that this host runs. A request chooses one by name. */
  readonly engines: readonly Engine[];
  readonly cache: FetchCache;
  /** Compiled compressors, for hosts that cannot compile WASM. */
  readonly compressors?: CompressionModules;
}

/** Extension for a file that is plain JavaScript. The core reads `.js` as TypeScript, which hides a missing export. */
export const STRICT = ".strict";

/** Build a plan. An error in the source is a result. Any other error is a fault, and throws. */
export async function run(plan: PlanType, { engines, cache, compressors }: Tools): Promise<OutcomeType> {
  const engine = engines.find(({ name }) => name === plan.engine.name);
  if (!engine) throw new Error(`This host does not run ${plan.engine.name}.`);
  const { format, platform, minify, target, external, compression } = plan.options;
  const files = await useFileSystem();
  for (const [path, content] of Object.entries(plan.files)) await setFile(files, path, content);

  const started = performance.now();
  try {
    await using built = await build({
      entryPoints: [plan.entry],
      installed: plan.installed,
      esbuild: {
        format, platform, minify, target: [target], external: [...external],
        loader: { [STRICT]: "js" },
        logLevel: "silent",
        metafile: true,
      },
    }, { engine, files, cache });
    const duration = performance.now() - started;

    const output = built.contents.find(({ path }) => path.endsWith(".js"));
    if (!output || !built.metafile) throw new Error("The engine returned no JavaScript or no metafile.");

    const size = await compress(built.contents.map(({ contents }) => contents), { type: compression }, compressors);
    const install = built.installSizes.map(([name, bytes]) => ({ package: name, bytes })).sort((a, b) => b.bytes - a.bytes);
    return {
      state: "done",
      artifacts: {
        output: output.text,
        modules: listModules(built.metafile),
        warnings: built.warnings.map(toWarning),
        metafile: built.metafile,
        analysis: await engine.analyze(built.metafile, { color: false }),
      },
      result: {
        size: { raw: size.rawUncompressedSize, compressed: size.rawCompressedSize, compression },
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

function toWarning({ text, location }: ESBUILD.Message): WarningType {
  return { text, ...location ? { ...locate(location.file), line: location.line, column: location.column } : {} };
}
