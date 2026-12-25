import type { RegistryConfig } from "@bundle/utils/npmrc";
import { getAuthHeaderForRegistry, parseNpmrc } from "@bundle/utils/npmrc";

/** The registries of a tenant. The two parts are apart, because only the first one may be in a build. */
export interface RegistriesType {
  /** Addresses, by scope. A build has them. */
  readonly registry: RegistryConfig;
  /** Tokens, by the address that they are for: `{ "npm.team-1.com/": "abc" }`. */
  readonly tokens: Readonly<Record<string, string>>;
}

/** The `.npmrc` or the address cannot be used. The message is for the person who wrote it, and never has a token. */
export class RegistryError extends Error {
  override readonly name = "RegistryError";
}

/** Redirects that a download may follow. The Fetch standard allows 20, and registries need one or two. */
const MAX_REDIRECTS = 5;

/** Names that only a private network knows. */
const PRIVATE = /(?:^|\.)(?:internal|local|localhost|lan|arpa|home|corp)\.?$/u;

/**
 * Say if a server may read this address for someone else: `https`, and a public name.
 *
 * An IP address is refused, also a public one, because `169.254.169.254` gives the credentials of a cloud server. The
 * `URL` class writes `0x7f.1` and `2130706433` as `127.0.0.1`, so the check sees the real address.
 *
 * It does not ask DNS. A public name can still point to a private address, and only the network of the host can stop that.
 */
export function isPublic({ protocol, hostname, username, password }: URL): boolean {
  if (protocol !== "https:" || username || password) return false;
  if (hostname.startsWith("[") || /^[\d.]+$/u.test(hostname)) return false;
  return hostname.includes(".") && !PRIVATE.test(hostname);
}

/**
 * Read an `.npmrc` that a tenant saves.
 *
 * It is strict, because a mistake here shows up later as a package that does not exist.
 */
export function readNpmrc(text: string): RegistriesType {
  // Without the text itself: this message can go to a log
  if (/\$\{/u.test(text)) throw new RegistryError("Write the token itself. bundlejs cannot read variables such as ${NPM_TOKEN}.");
  if (/^\s*\/\/.*:(?:_auth|username|_password)\s*=/mu.test(text)) throw new RegistryError("Only `_authToken` works. Ask your registry for a token that can only read.");

  const { authTokens: tokens = {}, ...registry } = parseNpmrc(text, { extractAuth: true });
  const addresses = [registry.registry, ...Object.values(registry.scopedRegistries ?? {}), ...Object.keys(tokens).map((key) => `https://${key}`)];
  for (const address of addresses) {
    if (address === undefined) continue;
    if (!URL.canParse(address)) throw new RegistryError("The address of a registry is not valid.");
    const url = new URL(address);
    if (!isPublic(url)) throw new RegistryError(`${url.host} must be a public name with https, and without a password in it.`);
  }
  if (addresses.every((address) => address === undefined)) throw new RegistryError("This .npmrc names no registry.");
  return { registry, tokens };
}

/**
 * Make the `fetch` of a space. It adds the token of a registry, and reads only public addresses.
 *
 * It follows redirects itself. A registry often sends a tarball from another server, and that one must not get the token.
 * A public server can also redirect to a private one, so each address is checked again.
 */
export function createFetch({ tokens = {}, send = fetch }: { readonly tokens?: RegistriesType["tokens"]; readonly send?: typeof fetch } = {}): typeof fetch {
  return async (input, init) => {
    let request = new Request(input, init);
    for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
      const url = new URL(request.url);
      if (!isPublic(url)) throw new RegistryError(`${url.host} is not a public address.`);

      const headers = new Headers(request.headers);
      const token = getAuthHeaderForRegistry(url.href, { authTokens: { ...tokens } });
      if (token) headers.set("authorization", token);
      const response = await send(new Request(request, { headers, redirect: "manual" }));

      const location = response.headers.get("location");
      if (response.status < 300 || response.status > 399 || !location) return response;
      await response.body?.cancel();
      // From the request without the token, so the next server does not get it
      request = new Request(new URL(location, url), { method: request.method, headers: request.headers, signal: request.signal });
    }
    throw new RegistryError(`More than ${MAX_REDIRECTS} redirects from ${new URL(request.url).host}.`);
  };
}
