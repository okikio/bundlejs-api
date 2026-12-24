import type { ModuleType } from "../contract/schemas.ts";

/** The part of esbuild's metafile that says how much of each input is in an output. */
interface MetafileType {
  outputs: Record<string, { inputs: Record<string, { bytesInOutput: number }> }>;
}

/** `https://unpkg.com/react@19.2.0/index.js` */
const UNPKG = /^\/(?<package>(?:@[^/]+\/)?[^/@]+@[^/]+)\/(?<path>.+)$/u;

/** `https://jsr.io/@std/bytes/1.0.6/concat.ts` */
const JSR = /^\/(?<name>@[^/]+\/[^/]+)\/(?<version>[^/]+)\/(?<path>.+)$/u;

/**
 * List the modules of a bundle, largest first.
 *
 * A module that the bundler removed completely is not in the list. The sum is a
 * little less than the size of the bundle, because the code between modules
 * belongs to none of them.
 */
export function listModules({ outputs }: MetafileType): ModuleType[] {
  return Object.values(outputs)
    .flatMap(({ inputs }) => Object.entries(inputs))
    .filter(([, { bytesInOutput }]) => bytesInOutput > 0)
    .map(([input, { bytesInOutput }]) => ({ ...locate(input), bytes: bytesInOutput }))
    .sort((a, b) => b.bytes - a.bytes || (a.path < b.path ? -1 : 1));
}

/** Name the package of an input. An input is a URL or a path, after the namespace of the plugin that loaded it. */
function locate(input: string): Omit<ModuleType, "bytes"> {
  const path = input.replace(/^(http-url|virtual-filesystem):/, "");
  const url = URL.parse(path);
  if (!url) return { path };

  if (url.hostname === "jsr.io") {
    const { name, version, path } = JSR.exec(url.pathname)?.groups ?? {};
    if (name) return { package: `jsr:${name}@${version}`, path };
  }
  const { package: specifier, path: file } = UNPKG.exec(url.pathname)?.groups ?? {};
  return specifier ? { package: specifier, path: file } : { path };
}
