import type { ModuleType } from "../builds.ts";

/** The part of esbuild's metafile that says how much of each input is in an output. */
interface MetafileType {
  readonly outputs: Record<string, { readonly inputs: Record<string, { readonly bytesInOutput: number }> }>;
}

/** Folder in memory of each unpacked tarball, with the package that is in it. */
export type MountsType = Readonly<Record<string, string>>;

/** How each place writes a package in a path. The first pattern that matches decides. */
const PACKAGES: readonly { host: RegExp; path: RegExp; prefix?: string }[] = [
  { host: /^jsr\.io$/u, path: /^\/(?<name>@[^/]+\/[^/]+)\/(?<version>[^/]+)\/(?<file>.+)$/u, prefix: "jsr:" },
  { host: /^cdn\.jsdelivr\.net$/u, path: /^\/gh\/(?<name>[^/]+\/[^/@]+)@(?<version>[^/]+)\/(?<file>.+)$/u, prefix: "github:" },
  { host: /^raw\.githubusercontent\.com$/u, path: /^\/(?<name>[^/]+\/[^/]+)\/(?<version>[^/]+)\/(?<file>.+)$/u, prefix: "github:" },
  // `/-/clsx@v2.1.1-wCGf6vckcfj30nY2Yi0k/dist=es2019,mode=imports/optimized/clsx.js`
  { host: /^cdn\.skypack\.dev$/u, path: /^\/(?:-|pin)\/(?<name>(?:@[^/]+\/)?[^/@]+)@v(?<version>[^/]+)-\w+\/(?<file>.+)$/u },
  { host: /./u, path: /^(?:\/npm)?\/(?<name>(?:@[^/]+\/)?[^/@]+)@(?<version>[^/]+)\/(?<file>.+)$/u },
];

/**
 * List the modules of a bundle, largest first.
 *
 * A module that the bundler removed completely is not in the list. The sum is a little less than the size of the
 * bundle, because the code between modules belongs to none of them.
 */
export function listModules({ outputs }: MetafileType, mounts: MountsType): ModuleType[] {
  return Object.values(outputs)
    .flatMap(({ inputs }) => Object.entries(inputs))
    .filter(([, { bytesInOutput }]) => bytesInOutput > 0)
    .map(([input, { bytesInOutput }]) => ({ ...locate(input, mounts), bytes: bytesInOutput }))
    .sort((a, b) => b.bytes - a.bytes || (a.path < b.path ? -1 : 1));
}

/** Name the package of an input. An input is a URL or a path, after the namespace of the plugin that loaded it. */
export function locate(input: string, mounts: MountsType): Omit<ModuleType, "bytes"> {
  const path = input.replace(/^(http-url|virtual-filesystem|css-url):/u, "");
  for (const [root, name] of Object.entries(mounts)) {
    if (path.startsWith(`${root}/`)) return { package: name, path: path.slice(root.length + 1) };
  }
  const url = URL.parse(path);
  if (!url) return { path };
  for (const pattern of PACKAGES) {
    const { name, version, file } = pattern.host.test(url.hostname) && pattern.path.exec(url.pathname)?.groups || {};
    if (name && file) return { package: `${pattern.prefix ?? ""}${name}@${version}`, path: file };
  }
  return { path };
}
