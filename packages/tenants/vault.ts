import { decodeBase64Url, encodeBase64Url } from "@std/encoding/base64url";

/** What a secret is, and whose. A sealed text opens only with the same two. */
export interface PlaceType {
  readonly tenant: string;
  readonly name: string;
}

export interface Vault {
  /** Encrypt a text with the current key. */
  seal(place: PlaceType, text: string): Promise<string>;
  /** Rejects with a {@link SealError} when the text is from another place, was changed, or needs a key that is gone. */
  open(place: PlaceType, sealed: string): Promise<string>;
  /** `false` if an older key sealed it. Seal it again, and then the old key can go. */
  isCurrent(sealed: string): boolean;
}

export interface VaultOptions {
  /** 32 random bytes by key ID. Keep them in the secrets of the host, and never in the database. */
  readonly keys: Readonly<Record<string, Uint8Array<ArrayBuffer>>>;
  /** ID of the key that seals. The others only open. */
  readonly current: string;
}

/** It has no detail, because the reason would help someone who tries texts. */
export class SealError extends Error {
  override readonly name = "SealError";
  constructor() {
    super("This secret cannot be opened.");
  }
}

const VERSION = "v1";
/** The size that AES-GCM is made for. */
const NONCE = 12;

/**
 * Encrypt the secrets of tenants with AES-256-GCM.
 *
 * Each tenant has a key of its own, made from the key of the host. The place is part of the seal too, so someone who can
 * write to the database cannot copy the token of one tenant to another.
 *
 * @example
 * ```ts
 * const vault = createVault({ keys: { "2026-12": bytes }, current: "2026-12" });
 * const sealed = await vault.seal({ tenant: "team_1", name: "npmrc" }, "//npm.team-1.com/:_authToken=abc");
 * ```
 */
export function createVault({ keys, current }: VaultOptions): Vault {
  for (const [id, bytes] of Object.entries(keys)) {
    if (!/^[\w-]+$/u.test(id)) throw new TypeError(`"${id}" cannot be the ID of a key.`);
    if (bytes.length !== 32) throw new RangeError(`The key "${id}" must have 32 bytes.`);
  }
  if (!Object.hasOwn(keys, current)) throw new TypeError(`The current key "${current}" is absent.`);

  const encoder = new TextEncoder();

  async function derive(id: string, tenant: string): Promise<CryptoKey> {
    const base = await crypto.subtle.importKey("raw", keys[id]!, "HKDF", false, ["deriveKey"]);
    const params = { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: encoder.encode(`bundlejs:tenant:${tenant}`) };
    return await crypto.subtle.deriveKey(params, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  // JSON keeps the parts apart: ("a", "bc") and ("ab", "c") must not be the same place
  const algorithm = (id: string, { tenant, name }: PlaceType, iv: Uint8Array<ArrayBuffer>) =>
    ({ name: "AES-GCM", iv, additionalData: encoder.encode(JSON.stringify([VERSION, id, tenant, name])) });

  return {
    async seal(place, text) {
      const nonce = crypto.getRandomValues(new Uint8Array(NONCE));
      const bytes = await crypto.subtle.encrypt(algorithm(current, place, nonce), await derive(current, place.tenant), encoder.encode(text));
      return [VERSION, current, encodeBase64Url(nonce), encodeBase64Url(bytes)].join(".");
    },
    async open(place, sealed) {
      try {
        const [version, id = "", nonce = "", bytes = "", ...rest] = sealed.split(".");
        if (version !== VERSION || rest.length || !Object.hasOwn(keys, id)) throw new SealError();
        const text = await crypto.subtle.decrypt(algorithm(id, place, decodeBase64Url(nonce)), await derive(id, place.tenant), decodeBase64Url(bytes));
        return new TextDecoder().decode(text);
      } catch {
        throw new SealError();
      }
    },
    isCurrent: (sealed) => sealed.startsWith(`${VERSION}.${current}.`),
  };
}
