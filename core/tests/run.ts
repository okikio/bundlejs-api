import type { Engine } from "../mod.ts";
import type { BuildConfig } from "../types.ts";
import * as rolldown from "rolldown";
import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { build, Esbuild, setFile, useFileSystem } from "../mod.ts";
import { Rolldown } from "../engine/rolldown/rolldown.ts";

/** Fails for each request, so a test that uses it needs no network. */
export const offline = new FetchCache({ fetch: () => Promise.resolve(new Response("no", { status: 404 })) });

export type FilesType = Record<string, string | Uint8Array<ArrayBuffer>>;

/** Both engines, on one esbuild. Close it after the last test. */
export function openEngines() {
  const esbuild = new Esbuild();
  return { engines: [esbuild, new Rolldown(rolldown, { css: esbuild })] as Engine[], close: () => esbuild[Symbol.asyncDispose]() };
}

/** Build `/index.tsx`, and return its JavaScript and CSS. */
export async function bundle(engine: Engine, sources: FilesType, { esbuild, ...config }: Partial<BuildConfig> = {}, cache = offline) {
  const files = await useFileSystem();
  for (const [path, content] of Object.entries(sources)) await setFile(files, path, content as string);
  await using built = await build({ entryPoints: ["/index.tsx"], ...config, esbuild: { logLevel: "silent", ...esbuild } }, { engine, files, cache });
  const read = (extension: string) => built.contents.find(({ path }) => path.endsWith(extension))?.text ?? "";
  return { js: read(".js"), css: read(".css").trim(), built };
}

/** Run the output, and return what it exports. */
// deno-lint-ignore no-explicit-any
export async function run(js: string): Promise<any> {
  return await import(`data:text/javascript;base64,${new TextEncoder().encode(js).toBase64()}`);
}
