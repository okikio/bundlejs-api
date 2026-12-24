import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import type { EngineSource } from "../engines.ts";
import { encodeBase64 } from "@std/encoding/base64";
import { ask, pin, REGISTRY } from "@bundle/utils/pin";
import { getPackageOfVersion } from "@bundle/utils/npm-search";
import { satisfies, tryParse, tryParseRange } from "@bundle/utils/semver";
import { untar } from "@bundle/utils/untar";
import { Esbuild, type EsbuildModule } from "./esbuild.ts";

const PACKAGE = "esbuild-wasm";

/** Older versions cannot stop, so they would keep their memory until the process ends. */
const SUPPORTED = ">=0.20.0";

/**
 * Every published version of esbuild since 0.20, downloaded from npm when a build asks for it.
 *
 * It runs the code that it downloads, so it compares the file with the hash that the registry gives.
 *
 * This needs a host that can import a `data:` URL and compile WASM: Deno, Node, Bun and browsers. A Cloudflare Worker
 * can do neither. There, a Dynamic Worker can load another version.
 */
export function esbuildVersions(cache: FetchCache): EngineSource {
  return {
    name: "esbuild",
    async find(range) {
      // Without a request, because no version can match
      if (range !== "latest" && !tryParseRange(range)) return;
      const { version } = await pin(`${PACKAGE}@${range}`, { cache });
      return satisfies(tryParse(version)!, tryParseRange(SUPPORTED)!) ? version : undefined;
    },
    async open(version) {
      const files = await download(version, cache);
      const code = files.get("package/esm/browser.min.js");
      const wasm = files.get("package/esbuild.wasm");
      if (!code || !wasm) throw new Error(`${PACKAGE}@${version} has no build for browsers.`);

      const module: EsbuildModule = await import(`data:text/javascript;base64,${encodeBase64(code)}`);
      return new Esbuild({ module, wasm: await WebAssembly.compile(wasm), worker: false });
    },
  };
}

async function download(version: string, cache: FetchCache): Promise<Map<string, Uint8Array<ArrayBuffer>>> {
  const specifier = `${PACKAGE}@${version}`;
  const { dist } = await ask(specifier, () => getPackageOfVersion(specifier, REGISTRY, { cache }));
  const { response } = await ask(specifier, () => cache.request(dist.tarball));
  const archive = await response.bytes() as Uint8Array<ArrayBuffer>;
  await verify(archive, dist.integrity, specifier);

  const unzipped = new Response(archive).body!.pipeThrough(new DecompressionStream("gzip"));
  const files = untar(await new Response(unzipped).bytes());
  return new Map(Array.from(files, ({ path, content }) => [path, content]));
}

/** Compare a file with `sha512-...` from the registry. */
async function verify(bytes: Uint8Array<ArrayBuffer>, integrity: string | undefined, specifier: string): Promise<void> {
  const expected = integrity?.split(" ").find((hash) => hash.startsWith("sha512-"));
  const actual = `sha512-${encodeBase64(await crypto.subtle.digest("SHA-512", bytes))}`;
  if (expected !== actual) throw new Error(`${specifier} does not have the hash that the registry gives.`);
}
