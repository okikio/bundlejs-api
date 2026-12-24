import type { CompressionModules } from "@bundle/compress";
import type { Engine } from "@bundle/core";
import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import type { OutcomeType, PlanType } from "./builds.ts";
import { compress } from "@bundle/compress";
import { build, setFile, useFileSystem } from "@bundle/core";
import { listModules } from "./bundler/modules.ts";

/** Live parts that a host lends to each build. */
export interface Tools {
  readonly engine: Engine;
  readonly cache: FetchCache;
  /** Compiled compressors, for hosts that cannot compile WASM. */
  readonly compressors?: CompressionModules;
}

/** Extension for a file that is plain JavaScript. The core reads `.js` as TypeScript, which hides a missing export. */
export const STRICT = ".strict";

/** Build a plan. An error in the source is a result. Any other error is a fault, and throws. */
export async function run(plan: PlanType, { engine, cache, compressors }: Tools): Promise<OutcomeType> {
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
    return {
      state: "done",
      output: output.text,
      modules: listModules(built.metafile),
      result: {
        size: { raw: size.rawUncompressedSize, compressed: size.rawCompressedSize, compression },
        duration,
        warnings: built.warnings.map(({ text }) => text),
      },
    };
  } catch (error) {
    const { messages } = error as { messages?: string[] };
    if (!messages) throw error;
    return { state: "failed", messages };
  }
}
