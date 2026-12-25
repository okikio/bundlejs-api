import type { AsyncDisposableStack } from "@bundle/utils/dispose";
import { delay } from "@std/async/delay";
import { LruCache } from "./lru.ts";

/** Responses kept in memory when the host has no Cache API. */
const MEMORY_CAPACITY = 300;

/** Redirects kept in memory. One entry is two URLs, so this can be larger. */
const REDIRECT_CAPACITY = 500;

/** Cache API bucket that holds package files. */
const STORAGE_NAME = "EXTERNAL_FETCHES";

/**
 * Headers that describe the body as it was sent. `fetch` has already decoded
 * the body, so a stored copy with these headers would describe other bytes.
 */
const TRANSFER_HEADERS = ["content-encoding", "content-length", "transfer-encoding"];

/** A server that has these problems often answers a moment later. */
const TEMPORARY_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

/** Wait before the first repeat, in milliseconds. It doubles each time. */
const RETRY_DELAY = 200;

/** The server answered with an error. A failed connection is a `TypeError` instead. */
export class StatusError extends Error {
  override readonly name = "StatusError";
  constructor(readonly status: number, statusText: string, readonly url: string) {
    super(`HTTP ${status}: ${statusText} for ${url}`);
  }
}

/** A response after the whole body arrived. Unlike `Response`, it can be read many times. */
interface SnapshotType {
  /** URL after redirects. */
  readonly url: string;
  readonly status: number;
  readonly statusText: string;
  readonly headers: Headers;
  readonly body: ArrayBuffer;
}

export interface FetchResult {
  /** URL after redirects. Resolve relative imports against this one, not the requested URL. */
  url: string;
  /** Response that belongs to this caller. Its body is unread. */
  response: Response;
  /** True when no request was needed. */
  fromCache: boolean;
  /** True when `url` differs from the requested URL. */
  redirected: boolean;
  /** Settles when the background refresh ends. Absent when no refresh started. It never rejects. */
  pending?: Promise<void>;
}

export interface FetchOptions {
  /** Options for the request, such as headers or the method. Only GET responses are cached. */
  init?: RequestInit;
  /**
   * How often to repeat a request that failed for a temporary reason. A `404` is an answer, so it is never repeated.
   *
   * @default 2
   */
  retries?: number;
  /** Cache of the host. Without one, the request uses the cache of this module. */
  cache?: FetchCache;
  /**
   * How to use the cache:
   * - `normal` returns a cached response and refreshes it in the background.
   * - `force` returns a cached response without a refresh.
   * - `reload` always sends a request and stores the response.
   * - `no-store` always sends a request and stores nothing.
   *
   * @default "normal"
   */
  cacheMode?: "normal" | "force" | "reload" | "no-store";
  /**
   * Ends background refreshes when the build ends. Without a signal no refresh
   * starts, because nothing could stop it. Requests that the caller waits for
   * ignore this signal.
   */
  signal?: AbortSignal;
  /** Build scope that waits for background refreshes before it closes. */
  scope?: AsyncDisposableStack;
}

/** Host capabilities that a {@link FetchCache} borrows. */
export interface FetchCacheOptions {
  /** Persistent store. Without one, responses stay in memory until the cache is dropped. */
  storage?: CacheStorage;
  /** Name of the bucket in the store. Give each tenant its own. @default "EXTERNAL_FETCHES" */
  name?: string;
  /** Sends the requests. @default globalThis.fetch */
  fetch?: typeof fetch;
}

/**
 * Fetches package files and keeps complete copies of them.
 *
 * Two rules protect a build:
 *
 * - A response is stored only after its whole body arrived. A build ends its
 *   background refreshes when it finishes. If the body went straight to the
 *   store, a refresh that ended early would leave half a file there, and the
 *   next build would read that half as valid source code.
 * - Each caller gets its own `Response`. A body can be read once, so a shared
 *   response would fail for the second reader.
 *
 * Responses are stored under the URL after redirects. CDNs redirect
 * `lodash@latest` to `lodash@4.17.21`, and relative imports in that file must
 * resolve against the second URL.
 *
 * @example
 * ```ts
 * const cache = new FetchCache({ storage: caches });
 * const { url, response } = await cache.request("https://esm.sh/lodash@latest");
 * const debounce = new URL("./debounce", url);
 * ```
 */
export class FetchCache {
  readonly #storage?: CacheStorage;
  readonly #name: string;
  readonly #fetch: typeof fetch;
  readonly #memory = new LruCache<string, SnapshotType>(MEMORY_CAPACITY);
  /** Requested URL to final URL. Lets a request for an alias find its stored file. */
  readonly #redirects = new LruCache<string, string>(REDIRECT_CAPACITY);
  /** Cacheable requests that are still running, so equal requests share one download. */
  readonly #running = new Map<string, Promise<SnapshotType>>();
  #bucket?: Promise<Cache>;

  constructor(options: FetchCacheOptions = {}) {
    this.#storage = options.storage;
    this.#name = options.name ?? STORAGE_NAME;
    // Look up the global on each call, so that a host can replace it after construction.
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
  }

  /** Get a URL from the cache or the network. Rejects when the status is not 2xx. */
  async request(url: string, options: FetchOptions = {}): Promise<FetchResult> {
    const { init = {}, cacheMode = "normal", signal, scope } = options;
    const cacheable = (init.method ?? "GET").toUpperCase() === "GET" && cacheMode !== "no-store";
    if (!cacheable) {
      const response = await this.#send(url, init, options.retries);
      return result(url, response.url || url, response, false);
    }

    const cached = cacheMode === "reload" ? undefined : await this.#read(url);
    if (!cached) {
      const snapshot = await this.#download(url, init, options.retries);
      return result(url, snapshot.url, restore(snapshot), false);
    }

    if (cacheMode !== "normal" || !signal) return result(url, cached.url, restore(cached), true);

    const pending = this.#refresh(url, cached.url, { ...init, signal });
    if (scope && !scope.disposed) scope.adopt(pending, () => pending);
    return { ...result(url, cached.url, restore(cached), true), pending };
  }

  /** Forget every response, in memory and in the persistent store. */
  async clear(): Promise<void> {
    this.#memory.clear();
    this.#redirects.clear();
    this.#bucket = undefined;
    await this.#storage?.delete(this.#name);
  }

  /** Send a request. An error status rejects, because an error page is never a package file. */
  async #send(url: string, init: RequestInit, retries = 2): Promise<Response> {
    for (let attempt = 0;; attempt++) {
      try {
        const response = await this.#fetch(url, { redirect: "follow", ...init });
        if (response.ok) return response;

        // An unread body keeps the connection open. Workers allow only six at a time.
        await response.body?.cancel();
        throw new StatusError(response.status, response.statusText, url);
      } catch (error) {
        const temporary = !(error instanceof StatusError) || TEMPORARY_STATUS.has(error.status);
        if (!temporary || attempt >= retries || init.signal?.aborted) throw error;
        await delay(RETRY_DELAY * 2 ** attempt, init.signal ? { signal: init.signal } : {});
      }
    }
  }

  /** Download and store a URL, or join a download of the same URL. */
  #download(url: string, init: RequestInit, retries?: number): Promise<SnapshotType> {
    const running = this.#running.get(url);
    if (running) return running;

    const download = this.#save(url, init, retries).finally(() => this.#running.delete(url));
    this.#running.set(url, download);
    return download;
  }

  /** Read the whole body, then store it. Nothing is stored when the body does not arrive. */
  async #save(url: string, init: RequestInit, retries?: number): Promise<SnapshotType> {
    const response = await this.#send(url, init, retries);
    const snapshot = await capture(response, response.url || url);

    try {
      const bucket = await this.#open();
      if (bucket) await bucket.put(snapshot.url, restore(snapshot));
      else this.#memory.set(snapshot.url, snapshot);
      if (url !== snapshot.url) this.#redirects.set(url, snapshot.url);
    } catch (error) {
      // The caller has its bytes. A full or read-only store only costs a later download.
      console.error(`[cache] Failed to store ${snapshot.url}:`, error);
    }
    return snapshot;
  }

  /** Read a stored response by its requested or final URL. */
  async #read(url: string): Promise<SnapshotType | undefined> {
    const finalUrl = this.#redirects.get(url) ?? url;
    const stored = await (await this.#open())?.match(finalUrl);
    return stored ? await capture(stored, finalUrl) : this.#memory.get(finalUrl);
  }

  /**
   * Download a cached URL again, so the next build sees a new version.
   *
   * The requested URL goes first, because `lodash@latest` can point to a newer
   * release. It can also be a guess without a file extension that returned 404
   * before; then the final URL is the one to refresh.
   */
  async #refresh(url: string, finalUrl: string, init: RequestInit): Promise<void> {
    try {
      await this.#save(url, init);
    } catch (error) {
      if (init.signal?.aborted) return;
      if (url !== finalUrl && error instanceof StatusError && error.status === 404) return await this.#refresh(finalUrl, finalUrl, init);
      console.error(`[cache] Background refresh failed for ${url}:`, error);
    }
  }

  #open(): Promise<Cache> | undefined {
    return this.#bucket ??= this.#storage?.open(this.#name);
  }
}

/** Read a response into a form that can be stored and read again. */
async function capture(response: Response, url: string): Promise<SnapshotType> {
  const headers = new Headers(response.headers);
  for (const name of TRANSFER_HEADERS) headers.delete(name);
  return { url, status: response.status, statusText: response.statusText, headers, body: await response.arrayBuffer() };
}

/** Make a new, unread response from stored bytes. */
function restore({ body, status, statusText, headers }: SnapshotType): Response {
  return new Response(body, { status, statusText, headers });
}

function result(requested: string, url: string, response: Response, fromCache: boolean): FetchResult {
  return { url, response, fromCache, redirected: requested !== url };
}

/**
 * Cache for the old hosts, which do not pass their own.
 *
 * It goes away together with `edge/` and `cloudflare/`.
 */
const shared = new FetchCache({ storage: "caches" in globalThis ? globalThis.caches : undefined });

/** Fetch with `options.cache`, or with the shared cache. See {@link FetchCache.request}. */
export function fetchWithCache(url: string, options: FetchOptions = {}): Promise<FetchResult> {
  return (options.cache ?? shared).request(url, options);
}

/** Forget every response in the shared cache. */
export function clearCache(): Promise<void> {
  return shared.clear();
}

/** Fetch a URL with the shared cache and read its bytes. */
export async function fetchContent(url: string, options: FetchOptions = {}): Promise<{
  url: string;
  content: Uint8Array;
  contentType: string | null;
  fromCache: boolean;
  redirected: boolean;
}> {
  const { response, ...rest } = await fetchWithCache(url, options);
  const contentType = response.headers.get("content-type");
  return { url: rest.url, content: new Uint8Array(await response.arrayBuffer()), contentType, fromCache: rest.fromCache, redirected: rest.redirected };
}

/**
 * Check that a URL exists, without reading its body.
 *
 * Some servers reject HEAD, so a failed HEAD request is repeated as GET.
 */
export async function fetchHeaders(url: string, options: FetchOptions = {}): Promise<{
  url: string;
  contentType: string | null;
  fromCache: boolean;
}> {
  const { init = {}, ...rest } = options;
  try {
    return await probe(url, { ...rest, init: { ...init, method: "HEAD" } });
  } catch {
    const found = await probe(url, { ...rest, init: { ...init, method: "GET" }, cacheMode: "no-store" });
    if (/text\/html/i.test(found.contentType ?? "")) throw new Error(`Received HTML instead of expected content for ${found.url}`);
    return found;
  }
}

async function probe(url: string, options: FetchOptions) {
  const { url: finalUrl, response, fromCache } = await fetchWithCache(url, options);
  // An unread body keeps the connection open. Workers allow only six at a time.
  await response.body?.cancel().catch(() => {});
  return { url: finalUrl, contentType: response.headers.get("content-type"), fromCache };
}
