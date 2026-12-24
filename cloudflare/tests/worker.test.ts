import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { convertV4MiniflareOptions, Miniflare, Response } from "miniflare";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Output of `pnpm run build`, which is the code that Cloudflare gets. */
const DIST = new URL("../dist/", import.meta.url);

/** Saved replies of the old-URL baseline. A request without a saved reply gets 599, so no test depends on the internet. */
const NETWORK = new URL("../../edge/tests/legacy/network.json", import.meta.url);

const TOKEN = "a-long-secret-token";

/** Bindings that a Worker gets in production, with storage on disk so that it survives a restart. */
async function open(storage: string, wait: number): Promise<Miniflare> {
  const replies = JSON.parse(await readFile(NETWORK, "utf8")) as Record<string, { status: number; headers: [string, string][]; text?: string; base64?: string }>;
  const files = (await readdir(DIST)).filter((name) => /\.(js|wasm)$/.test(name)).sort((a) => a === "index.js" ? -1 : 1);

  const worker = new Miniflare(convertV4MiniflareOptions({
    modulesRoot: DIST.pathname,
    modules: files.map((name) => ({ type: name.endsWith(".js") ? "ESModule" as const : "CompiledWasm" as const, path: join(DIST.pathname, name) })),
    compatibilityDate: "2026-04-12",
    compatibilityFlags: ["nodejs_compat"],
    bindings: { ADMIN_TOKEN: TOKEN, BUILD_WAIT_MS: String(wait) },
    kvNamespaces: ["BUNDLE_CACHE"],
    durableObjects: { BUNDLE_COORDINATOR: { className: "BundleCoordinator", useSQLite: true } },
    resourcePersistencePath: storage,
    serviceBindings: { ASSETS: () => new Response("asset") },
    outboundService(request) {
      const reply = replies[`${request.method} ${request.url}`];
      if (!reply) return new Response(`No saved reply for ${request.method} ${request.url}`, { status: 599 });
      const body = request.method === "HEAD" || reply.status === 204 ? null : reply.text ?? Buffer.from(reply.base64 ?? "", "base64");
      return new Response(body, { status: reply.status, headers: reply.headers });
    },
  }));
  await worker.ready;
  return worker;
}

describe("Worker", () => {
  let storage: string;
  let worker: Miniflare;

  async function send(path: string, json?: unknown, init: { method?: string; headers?: Record<string, string> } = {}) {
    const body = json === undefined ? {} : { method: "POST", body: JSON.stringify(json), headers: { "content-type": "application/json" } };
    const reply = await worker.dispatchFetch(`https://api.test${path}`, { ...body, ...init });
    const text = await reply.text();
    return { status: reply.status, headers: reply.headers, text, body: (/json/.test(reply.headers.get("content-type") ?? "") ? JSON.parse(text) : undefined) as any };
  }

  /** Ask for a build until it is no longer running. */
  async function finish(self: string) {
    for (;;) {
      const { body } = await send(self);
      if (body.state !== "running") return body;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  beforeAll(async () => {
    storage = await mkdtemp(join(tmpdir(), "bundlejs-"));
    worker = await open(storage, 60_000);
  });
  afterAll(async () => {
    await worker.dispose();
    await rm(storage, { recursive: true });
  });

  it("builds a package and returns its file", async () => {
    const { status, body } = await send("/v1/bundle?q=clsx@2.1.1");
    expect([status, body.state, body.size.raw]).toEqual([200, "done", 398]);
    expect((await send(body.links.output)).text).toContain("export{");
  });

  it("lists the modules of a build, and draws its size", async () => {
    const { body } = await send("/v1/bundle?q=clsx@2.1.1");
    expect((await send(body.links.modules)).body.modules).toEqual([{ package: "clsx@2.1.1", path: "dist/clsx.mjs", bytes: expect.any(Number) }]);

    const badge = await send("/v1/badge?q=clsx@2.1.1");
    expect(badge.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(badge.text).toContain(`<title>bundlejs: ${body.size.compressed} B (gzip)</title>`);
  });

  it("gives equal requests the same build", async () => {
    const replies = await Promise.all(Array.from({ length: 20 }, () => send("/v1/builds", { source: "export const shared = 1;" })));
    expect(replies.map(({ status }) => status)).toEqual(Array(20).fill(200));
    // The duration is different for each run, so equal bodies mean one build.
    expect(new Set(replies.map(({ text }) => text)).size).toBe(1);
  });

  it("keeps many different builds apart", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `value${i}`);
    const files = await Promise.all(names.map(async (name) => {
      const { body } = await send("/v1/builds", { source: `export const ${name} = 1;` });
      return (await send(body.links.output)).text;
    }));
    expect(files.map((text) => /value\d+/.exec(text)?.[0])).toEqual(names);
  });

  it("saves a file that is larger than one storage entry", async () => {
    // Different text at each position, so that parts in the wrong order fail. esbuild
    // writes `é` as `\xE9`, so the file is larger than the request may be.
    const value = Array.from({ length: 125_000 }, (_, i) => `${i}é`).join("");
    const { body } = await send("/v1/builds", { source: `export default ${JSON.stringify(value)};` });
    const { text } = await send(body.links.output);
    expect(Buffer.byteLength(text)).toBeGreaterThan(1024 * 1024);
    // `expect` would print the whole file.
    expect(text.replaceAll("\\xE9", "é").includes(value)).toBe(true);
  });

  it("reports an error in the source as a problem", async () => {
    const { status, body } = await send("/v1/builds", { source: "export const = 1;" });
    expect([status, body.type]).toEqual([422, "https://bundlejs.com/problems/build-failed"]);
  });

  it("removes a build only with the token", async () => {
    const { body } = await send("/v1/builds", { source: "export const removed = 1;" });
    expect((await send(body.links.self, undefined, { method: "DELETE" })).status).toBe(401);
    expect((await send(body.links.self, undefined, { method: "DELETE", headers: { authorization: `Bearer ${TOKEN}` } })).status).toBe(204);
    expect((await send(body.links.self)).status).toBe(404);
  });

  it("still answers the old URLs", async () => {
    const { status, body } = await send("/?q=clsx@2.1.1");
    expect([status, body.size.rawUncompressedSize]).toEqual([200, 398]);
  });

  describe("with a client that does not wait", () => {
    beforeAll(async () => {
      await worker.dispose();
      worker = await open(storage, 0);
    });

    it("finishes the build, and saves it across a restart", async () => {
      const { status, headers, body } = await send("/v1/builds", { source: "export const slow = 1;" });
      expect([status, headers.get("location")]).toEqual([202, body.links.self]);

      const done = await finish(body.links.self);
      expect(done.state).toBe("done");
      await worker.dispose();
      worker = await open(storage, 0);
      expect((await send(body.links.self)).body).toEqual(done);
    });

    it("runs a build again when the process stopped during it", async () => {
      const { body } = await send("/v1/builds", { source: "export const interrupted = 1;" });
      await worker.dispose();
      worker = await open(storage, 0);
      expect((await finish(body.links.self)).state).toBe("done");
    });
  });
});
