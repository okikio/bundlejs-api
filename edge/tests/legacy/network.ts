import { decodeBase64, encodeBase64 } from "@std/encoding/base64";

/** One saved reply. Binary bodies are base64 so that the file stays valid JSON. */
interface ReplyType {
  /** HTTP status that the origin sent. */
  status: number;
  /** URL after redirects. bundlejs resolves relative imports against it. */
  url: string;
  headers: [string, string][];
  /** Text body. Absent when `base64` holds the bytes. */
  text?: string;
  base64?: string;
}

/** Headers that change on each request, or describe an encoding that `fetch` already removed. */
const VOLATILE = /^(content-encoding|content-length|transfer-encoding|connection|set-cookie|date|age|expires|etag|server|vary|via|nel|report-to|alt-svc|cf-.*|x-.*|fly-.*|access-control-.*|cross-origin-.*|strict-transport-security|last-modified|accept-ranges|server-timing|content-security-policy|permissions-policy|referrer-policy|content-digest|npm-notice)$/i;

const TEXT = /json|text|javascript|svg/;

/**
 * Replays saved HTTP replies, so a build gives the same result on each run.
 *
 * With `record`, a request that has no saved reply goes to the real origin and
 * the reply is kept for {@link Network.save}. Without it, that request fails.
 * The failure is deliberate: a new outgoing request is a behavior change.
 */
export class Network {
  readonly #file: URL;
  readonly #record: boolean;
  readonly #replies: Map<string, ReplyType>;
  readonly #origin: typeof fetch;

  private constructor(file: URL, record: boolean, replies: Map<string, ReplyType>, origin: typeof fetch) {
    this.#file = file;
    this.#record = record;
    this.#replies = replies;
    this.#origin = origin;
  }

  /** Read the saved replies. `origin` is only called while recording. */
  static async open(file: URL, options: { record: boolean; origin: typeof fetch }): Promise<Network> {
    const saved = options.record ? {} : JSON.parse(await Deno.readTextFile(file)) as Record<string, ReplyType>;
    return new Network(file, options.record, new Map(Object.entries(saved)), options.origin);
  }

  /** Answer one request from the saved replies. */
  async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const request = new Request(input, init);
    const key = `${request.method} ${request.url}`;

    let reply = this.#replies.get(key);
    if (!reply) {
      if (!this.#record) throw new Error(`No saved reply for "${key}". Run "deno task record:legacy" if the request is intended.`);
      reply = await capture(await this.#origin(request));
      this.#replies.set(key, reply);
    }

    return restore(reply, request.method);
  }

  /** Write the replies in key order, so a new recording gives a small diff. */
  async save(): Promise<void> {
    const sorted = [...this.#replies].sort(([a], [b]) => a < b ? -1 : 1);
    await Deno.writeTextFile(this.#file, JSON.stringify(Object.fromEntries(sorted), null, 2) + "\n");
  }
}

/** Read a live response into the saved form. */
async function capture(response: Response): Promise<ReplyType> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  const headers = [...response.headers].filter(([name]) => !VOLATILE.test(name));
  const body = TEXT.test(response.headers.get("content-type") ?? "")
    ? { text: new TextDecoder().decode(bytes) }
    : { base64: encodeBase64(bytes) };
  return { status: response.status, url: response.url, headers, ...body };
}

/** Build a response that also reports the URL after redirects, which the constructor cannot set. */
function restore(reply: ReplyType, method: string): Response {
  const body = reply.text ?? decodeBase64(reply.base64 ?? "");
  const empty = method === "HEAD" || reply.status === 204 || reply.status === 304;
  const response = new Response(empty ? null : body, { status: reply.status, headers: reply.headers });
  return Object.defineProperty(response, "url", { value: reply.url });
}
