import { describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";

import { FetchCache } from "./fetch-and-cache.ts";

const FILE = "https://cdn.test/three.js";

/** Store with real `Response` semantics: a body that fails while it is written rejects `put`. */
class MemoryStorage implements Pick<CacheStorage, "open" | "delete"> {
  readonly files = new Map<string, { body: Uint8Array<ArrayBuffer>; headers: Headers }>();

  open(): Promise<Cache> {
    const files = this.files;
    return Promise.resolve({
      async match(url: string) {
        const file = files.get(url);
        return file && new Response(file.body, { headers: file.headers });
      },
      // Keeps the bytes that arrived before a failure. Some hosts do this, and it caused the original bug.
      async put(url: string, response: Response) {
        const file = { body: new Uint8Array(), headers: response.headers };
        files.set(url, file);
        for await (const chunk of response.body!) file.body = new Uint8Array([...file.body, ...chunk]);
      },
    } as unknown as Cache);
  }

  delete(): Promise<boolean> {
    this.files.clear();
    return Promise.resolve(true);
  }
}

/** Send `first` and then nothing more. The body fails when the request is aborted. */
function stalled(first: string, signal: AbortSignal, onStall: () => void): Response {
  let sent = false;
  return new Response(new ReadableStream({
    start: (controller) => signal.addEventListener("abort", () => controller.error(signal.reason)),
    pull(controller) {
      // The second pull means that the reader took the first part and waits for more.
      if (sent) return onStall();
      sent = true;
      controller.enqueue(new TextEncoder().encode(first));
    },
  }, { highWaterMark: 0 }));
}

describe("FetchCache", () => {
  it("keeps the stored file when a refresh ends before the whole body arrives", async () => {
    const storage = new MemoryStorage();
    const build = new AbortController();
    const stall = Promise.withResolvers<void>();
    let requests = 0;
    const cache = new FetchCache({
      storage: storage as unknown as CacheStorage,
      fetch: (_url, init) => Promise.resolve(++requests === 1 ? new Response("complete file") : stalled("comp", init!.signal!, stall.resolve)),
    });

    await cache.request(FILE);
    const { pending } = await cache.request(FILE, { signal: build.signal });
    await stall.promise;
    build.abort();
    await pending;

    const { response, fromCache } = await cache.request(FILE);
    expect(fromCache).toBe(true);
    expect(await response.text()).toBe("complete file");
  });

  for (const storage of [undefined, new MemoryStorage() as unknown as CacheStorage]) {
    it(`gives each caller an unread body ${storage ? "with" : "without"} the Cache API`, async () => {
      const cache = new FetchCache({ storage, fetch: () => Promise.resolve(new Response("source")) });

      const texts = [];
      for (let i = 0; i < 3; i++) texts.push(await (await cache.request(FILE)).response.text());
      expect(texts).toEqual(["source", "source", "source"]);
    });
  }

  it("downloads a file once for callers that ask at the same time", async () => {
    let requests = 0;
    const cache = new FetchCache({ fetch: () => Promise.resolve(new Response(`download ${++requests}`)) });

    const results = await Promise.all([cache.request(FILE), cache.request(FILE), cache.request(FILE)]);
    expect(await Promise.all(results.map(({ response }) => response.text()))).toEqual(["download 1", "download 1", "download 1"]);
  });

  it("downloads again after a failed request", async () => {
    let requests = 0;
    const cache = new FetchCache({ fetch: () => Promise.resolve(++requests === 1 ? new Response("busy", { status: 503 }) : new Response("source")) });

    await expect(cache.request(FILE, { retries: 0 })).rejects.toThrow("HTTP 503");
    expect(await (await cache.request(FILE)).response.text()).toBe("source");
  });

  it("does not store headers that describe the compressed body", async () => {
    const headers = { "content-encoding": "gzip", "content-length": "7", "content-type": "text/javascript" };
    const cache = new FetchCache({ fetch: () => Promise.resolve(new Response("source", { headers })) });

    await cache.request(FILE);
    const { response } = await cache.request(FILE);
    expect([...response.headers.keys()]).toEqual(["content-type"]);
  });

  it("finds a redirected file by the URL that was requested", async () => {
    const latest = "https://cdn.test/three@latest";
    const cache = new FetchCache({
      fetch: () => Promise.resolve(Object.defineProperty(new Response("source"), "url", { value: FILE })),
    });

    expect(await cache.request(latest)).toMatchObject({ url: FILE, fromCache: false, redirected: true });
    expect(await cache.request(latest)).toMatchObject({ url: FILE, fromCache: true, redirected: true });
  });
});

describe("retries", () => {
  /** Answers with each status in turn, and counts the requests. */
  function server(...statuses: number[]) {
    const calls: string[] = [];
    const cache = new FetchCache({
      fetch: (input) => {
        calls.push(String(input));
        const status = statuses[calls.length - 1] ?? 200;
        if (status === 0) return Promise.reject(new TypeError("connection reset"));
        return Promise.resolve(new Response("body", { status }));
      },
    });
    return { calls, cache };
  }

  it("repeats a request after a temporary failure", async () => {
    const { calls, cache } = server(503, 0);
    const { response } = await cache.request("https://cdn.test/a.js");
    expect(await response.text()).toBe("body");
    expect(calls).toHaveLength(3);
  });

  it("does not repeat a 404", async () => {
    const { calls, cache } = server(404);
    await expect(cache.request("https://cdn.test/a.js")).rejects.toMatchObject({ name: "StatusError", status: 404 });
    expect(calls).toHaveLength(1);
  });

  it("gives up after two repeats", async () => {
    const { calls, cache } = server(500, 500, 500, 200);
    await expect(cache.request("https://cdn.test/a.js")).rejects.toMatchObject({ status: 500 });
    expect(calls).toHaveLength(3);
  });
});
