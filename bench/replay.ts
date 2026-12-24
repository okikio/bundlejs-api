import { exists } from "@std/fs/exists";
import { sha256 } from "@okikio/hash/digest";

/** Attempts for one download while recording. CDNs refuse some of many requests at once. */
const ATTEMPTS = 5;

interface ReplyType {
  status: number;
  /** URL after redirects. */
  url: string;
  headers: [string, string][];
  body: ArrayBuffer;
}

/**
 * Replaces the global `fetch`, so that a benchmark measures bundlejs and not the internet.
 *
 * The first run downloads each file and saves it in `.cache`. Later runs and
 * later requests read it from memory, without delay. So the times show the work
 * of the bundler. `requests` shows what a real network would add.
 */
export class Replay implements Disposable {
  /** Requests since the last {@link reset}. */
  requests = 0;
  readonly #origin = globalThis.fetch;
  readonly #replies = new Map<string, Promise<ReplyType>>();
  readonly #folder = new URL("./.cache/", import.meta.url);

  constructor() {
    globalThis.fetch = (input, init) => this.#fetch(new Request(input, init));
  }

  reset(): void {
    this.requests = 0;
  }

  [Symbol.dispose](): void {
    globalThis.fetch = this.#origin;
  }

  async #fetch(request: Request): Promise<Response> {
    this.requests++;
    const key = `${request.method} ${request.url}`;
    if (!this.#replies.has(key)) this.#replies.set(key, this.#read(key, request));

    const { status, url, headers, body } = await this.#replies.get(key)!;
    const empty = request.method === "HEAD" || status === 204 || status === 304;
    return Object.defineProperty(new Response(empty ? null : body, { status, headers }), "url", { value: url });
  }

  async #read(key: string, request: Request): Promise<ReplyType> {
    const file = new URL(await sha256(key), this.#folder);
    if (!await exists(file)) await this.#download(file, request);

    const { base64, ...reply } = JSON.parse(await Deno.readTextFile(file));
    return { ...reply, body: Uint8Array.fromBase64(base64).buffer };
  }

  async #download(file: URL, request: Request): Promise<void> {
    let reply = await this.#origin(request.clone());
    for (let attempt = 1; reply.status >= 500 && attempt < ATTEMPTS; attempt++) {
      await reply.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
      reply = await this.#origin(request.clone());
    }
    if (reply.status >= 500) throw new Error(`HTTP ${reply.status} for ${request.url}`);

    const headers = [...reply.headers].filter(([name]) => !/^(content-encoding|content-length|transfer-encoding)$/.test(name));
    const base64 = new Uint8Array(await reply.arrayBuffer()).toBase64();
    await Deno.mkdir(this.#folder, { recursive: true });
    await Deno.writeTextFile(file, JSON.stringify({ status: reply.status, url: reply.url, headers, base64 }));
  }
}
