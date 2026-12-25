import type { LoaderType } from "@bundle/core/compilers/cloudflare";
import type { BuildConfig } from "@bundle/core/types";
import type { Compilers } from "@bundle/core/compilers";
import { build, setFile, useFileSystem } from "@bundle/core/index";
import { createCompilers } from "@bundle/core/compilers";
import { inDynamicWorker } from "@bundle/core/compilers/cloudflare";
import { Esbuild } from "@bundle/core/engine/esbuild";
import { FetchCache } from "@bundle/utils/fetch-and-cache";
import wasm from "@bundle/core/esbuild.wasm";

interface Env {
  readonly LOADER: LoaderType;
}
interface BodyType {
  readonly files: Record<string, string>;
  readonly config: BuildConfig;
}

let ready: { engine: Esbuild; cache: FetchCache; compilers: Compilers } | undefined;

/** Build a project in the real runtime of a Worker, where each compiler runs in a Dynamic Worker. */
export default {
  async fetch(request: Request, { LOADER }: Env): Promise<Response> {
    const { files: sources, config } = await request.json() as BodyType;
    if (!ready) {
      const engine = new Esbuild({ wasm });
      const cache = new FetchCache({ fetch: () => Promise.reject(new Error("This test has no network.")) });
      ready = { engine, cache, compilers: createCompilers({ engine, cache, starter: inDynamicWorker(LOADER) }) };
    }
    const files = await useFileSystem();
    for (const [path, text] of Object.entries(sources)) await setFile(files, path, text);
    try {
      await using built = await build({ entryPoints: ["/index.tsx"], ...config, esbuild: { minify: true, logLevel: "silent", ...config.esbuild } }, { ...ready, files });
      const read = (extension: string) => built.contents.find(({ path }) => path.endsWith(extension))?.text ?? "";
      return Response.json({ js: read(".js"), css: read(".css") });
    } catch (error) {
      const { messages, message } = error as Error & { messages?: string[] };
      return Response.json({ error: messages?.join("\n") ?? message });
    }
  },
};
