import type { CompressionModules } from "@bundle/compress";
import type { Engine } from "@bundle/core";
import type { ModuleType } from "../contract/schemas.ts";
import type { PlanType, ResultType } from "./builds.ts";

import { compress } from "@bundle/compress";
import { build, setFile, useFileSystem } from "@bundle/core";
import { listModules } from "./modules.ts";

/** Live parts that a host lends to each build. */
export interface Tools {
  readonly engine: Engine;
  /** Compiled compressors, for hosts that cannot compile WASM. */
  readonly compressors?: CompressionModules;
}

/** Result of one build, with the bundled file and its modules. */
export type OutcomeType =
  | { readonly state: "done"; readonly result: ResultType; readonly output: string; readonly modules: readonly ModuleType[] }
  | { readonly state: "failed"; readonly messages: readonly string[] };

/** Build a plan. An error in the source is a result. Any other error is a fault and throws. */
export async function run({ source, options }: PlanType, { engine, compressors }: Tools): Promise<OutcomeType> {
  const { format, platform, minify, target, external, compression } = options;
  const files = await useFileSystem();
  await setFile(files, "/index.tsx", source);

  const started = performance.now();
  try {
    await using built = await build({
      entryPoints: ["/index.tsx"],
      esbuild: { format, platform, minify, target: [target], external: [...external], logLevel: "silent", metafile: true },
    }, { engine, files });
    const duration = performance.now() - started;

    const output = built.contents.find(({ path }) => path.endsWith(".js"));
    if (!output || !built.metafile) throw new Error("The engine returned no JavaScript or no metafile");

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
