import { afterAll, afterEach, beforeAll, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { Esbuild } from "@bundle/core";
import { clearCache } from "@bundle/utils/fetch-and-cache";
import * as client from "@okikio/server/client";

import { MemoryBuilds } from "../builds/memory.ts";
import { listModules } from "../builds/modules.ts";
import { type OutcomeType, run } from "../builds/run.ts";
import * as contract from "../contract/mod.ts";
import { type Api, createApi, document, type PlanType } from "../mod.ts";
// The replies that the baseline of the old URLs uses. A request without a saved reply fails.
import { Network } from "../../edge/tests/legacy/network.ts";

const TOKEN = "a-long-secret-token";
const origin = globalThis.fetch;

describe("/v1", () => {
  const engine = new Esbuild();
  let api: Api;
  /** Number of builds that really ran. */
  let builds = 0;

  /** Open an API for one test. `execute` replaces the real build. */
  function open(options: { wait?: number; execute?: (plan: PlanType) => Promise<OutcomeType> } = {}): Api {
    builds = 0;
    const execute = options.execute ?? ((plan) => run(plan, { engine }));
    return api = createApi({
      engine,
      builds: new MemoryBuilds((plan) => {
        builds++;
        return execute(plan);
      }),
      config: { ADMIN_TOKEN: TOKEN, BUILD_WAIT_MS: options.wait ?? 60_000 },
    });
  }

  /** Send a request and read the JSON reply. */
  async function send(path: string, init: RequestInit & { json?: unknown } = {}) {
    const { json, ...rest } = init;
    const body = json === undefined ? {} : { method: "POST", body: JSON.stringify(json), headers: { "content-type": "application/json" } };
    const reply = await api.fetch(new Request(`https://api.test${path}`, { ...body, ...rest }));
    const text = await reply.text();
    return { status: reply.status, headers: reply.headers, text, body: /json/.test(reply.headers.get("content-type") ?? "") ? JSON.parse(text) : undefined };
  }

  beforeAll(async () => {
    await clearCache();
    const network = await Network.open(new URL("../../edge/tests/legacy/network.json", import.meta.url), { record: false, origin });
    // The npm and engine code calls the global `fetch`. There is no way to pass one in yet.
    globalThis.fetch = (input, init) => network.fetch(input, init);
  });
  afterEach(async () => await api[Symbol.asyncDispose]());
  afterAll(async () => {
    globalThis.fetch = origin;
    await engine[Symbol.asyncDispose]();
  });

  describe("modules", () => {
    it("names the package and the size of each module, largest first", async () => {
      open();
      const { body } = await send("/v1/builds", { json: { source: `export { clsx } from "clsx@2.1.1"; export const answer = 42;` } });
      const { status, body: list } = await send(body.links.modules);
      expect(status).toBe(200);
      expect(list.id).toBe(body.id);
      expect(list.modules).toEqual([
        { package: "clsx@2.1.1", path: "dist/clsx.mjs", bytes: expect.any(Number) },
        { path: "/index.tsx", bytes: expect.any(Number) },
      ]);

      const total = list.modules.reduce((sum: number, { bytes }: { bytes: number }) => sum + bytes, 0);
      expect(total).toBeLessThanOrEqual(body.size.raw);
      expect(total).toBeGreaterThan(body.size.raw * 0.8);
    });

    it("reads the package from the URLs of unpkg and JSR", () => {
      const bytes = (bytesInOutput: number) => ({ bytesInOutput });
      expect(listModules({
        outputs: {
          "/index.js": {
            inputs: {
              "http-url:https://unpkg.com/@scope/name@1.2.3-beta.1/lib/a.js": bytes(5),
              "http-url:https://jsr.io/@std/bytes/1.0.6/concat.ts": bytes(4),
              "http-url:https://example.com/a.js": bytes(3),
              "http-url:https://unpkg.com/removed@1.0.0/a.js": bytes(0),
            },
          },
        },
      })).toEqual([
        { package: "@scope/name@1.2.3-beta.1", path: "lib/a.js", bytes: 5 },
        { package: "jsr:@std/bytes@1.0.6", path: "concat.ts", bytes: 4 },
        { path: "https://example.com/a.js", bytes: 3 },
      ]);
    });

    it("answers 404 for a build that does not exist", async () => {
      open();
      expect((await send(`/v1/builds/${"0".repeat(64)}/modules`)).status).toBe(404);
    });
  });

  describe("badge", () => {
    const text = (svg: string) => /<title>(.*?)<\/title>/.exec(svg)?.[1];

    it("shows the same size as the build, and shares it", async () => {
      open();
      const { body } = await send("/v1/bundle?q=clsx@2.1.1");
      const badge = await send("/v1/badge?q=clsx@2.1.1");
      expect(badge.status).toBe(200);
      expect(badge.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
      expect(text(badge.text)).toBe(`bundlejs: ${body.size.compressed} B (gzip)`);
      expect(text((await send("/v1/badge?q=clsx@2.1.1&size=raw&label=clsx")).text)).toBe("clsx: 398 B (minified)");
      expect(builds).toBe(1);
    });

    it("returns an image for each problem that a README can meet", async () => {
      const gate = Promise.withResolvers<OutcomeType>();
      open({ wait: 0, execute: () => gate.promise });
      const running = await send("/v1/badge?q=clsx@2.1.1");
      expect([running.status, text(running.text)]).toEqual([200, "bundlejs: building"]);
      // A README must not keep this image for long.
      expect(running.headers.get("cache-control")).toBe("public, max-age=10");
      gate.resolve({ state: "failed", messages: ["no"] });
      await gate.promise;

      open({ execute: () => Promise.resolve({ state: "failed", messages: ["no"] }) });
      expect(text((await send("/v1/badge?q=clsx@2.1.1")).text)).toBe("bundlejs: build failed");
      expect(text((await send("/v1/badge?q=bundlejs-package-that-does-not-exist")).text)).toBe("bundlejs: package not found");
    });

    it("escapes the label, because it is part of the image", async () => {
      open();
      const { text: svg } = await send(`/v1/badge?q=clsx@2.1.1&label=${encodeURIComponent(`"><script>alert(1)</script>`)}`);
      expect(svg).not.toContain("<script");
      expect(svg).toContain("&lt;script&gt;");
    });

    it("rejects a query that describes no build", async () => {
      open();
      const { status, body } = await send("/v1/badge?q=clsx&format=wrong");
      expect(status).toBe(400);
      expect(body.type).toBe("https://bundlejs.com/problems/invalid-bundle");
    });
  });

  describe("builds", () => {
    it("builds a package, then returns its state and its file", async () => {
      open();
      const { status, body } = await send("/v1/builds", { json: { packages: [{ name: "clsx@2.1.1" }] } });
      expect(status).toBe(200);
      expect(body).toMatchObject({ state: "done", packages: ["clsx@2.1.1"], engine: { name: "esbuild", version: engine.version }, size: { raw: 398, compression: "gzip" }, warnings: [] });

      expect((await send(body.links.self)).body).toEqual(body);
      const file = await send(body.links.output);
      expect(file.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
      expect(new TextEncoder().encode(file.text).byteLength).toBe(398);
      const { clsx } = await import(`data:text/javascript,${encodeURIComponent(file.text)}`);
      expect(clsx("a", { b: true, c: false })).toBe("a b");
    });

    it("resolves a range to a version", async () => {
      open();
      const { body } = await send("/v1/builds", { json: { packages: [{ name: "clsx" }] } });
      expect(body.packages).toEqual(["clsx@2.1.1"]);
    });

    it("gives the same request the same ID, and builds it once", async () => {
      open();
      const requests = [
        { packages: [{ name: "clsx@2.1.1" }] },
        { packages: [{ name: "clsx" }], options: {} },
        { options: { minify: true, format: "esm" }, packages: [{ name: "clsx@2.1.1" }] },
      ];
      const ids = await Promise.all(requests.map(async (json) => (await send("/v1/builds", { json })).body.id));
      expect(new Set(ids).size).toBe(1);
      expect(builds).toBe(1);
    });

    it("gives another ID to a request with other options", async () => {
      open();
      const ids = await Promise.all([{}, { minify: false }, { format: "cjs" }].map(async (options) => (await send("/v1/builds", { json: { source: "export const a = 1;", options } })).body.id));
      expect(new Set(ids).size).toBe(3);
    });

    it("keeps only the exports that a request names", async () => {
      open();
      const { body } = await send("/v1/builds", { json: { packages: [{ name: "clsx@2.1.1", exports: ["default"] }] } });
      const { text } = await send(body.links.output);
      expect(Object.keys(await import(`data:text/javascript,${encodeURIComponent(text)}`))).toEqual(["default"]);
    });

    it("bundles several packages that each have a default export", async () => {
      open();
      const { body } = await send("/v1/builds", { json: { packages: [{ name: "clsx@2.1.1" }, { name: "spring-easing@2.3.3" }] } });
      const { text } = await send(body.links.output);
      expect(Object.keys(await import(`data:text/javascript,${encodeURIComponent(text)}`))).toEqual(expect.arrayContaining(["clsx", "default", "default2", "SpringEasing"]));
    });

    it("returns the messages of a build that fails", async () => {
      open();
      const { status, headers, body } = await send("/v1/builds", { json: { source: "export const = 1;" } });
      expect(status).toBe(422);
      expect(headers.get("content-type")).toBe("application/problem+json");
      expect(body).toMatchObject({ type: "https://bundlejs.com/problems/build-failed", messages: [expect.stringContaining("Expected identifier")] });
      // Plain text, not the HTML that the old pages show.
      expect(body.messages[0]).not.toContain("<span");
      expect((await send(`/v1/builds/${body.id}`)).body).toMatchObject({ state: "failed" });
    });

    it("names a package that does not exist", async () => {
      open();
      const { status, body } = await send("/v1/builds", { json: { packages: [{ name: "bundlejs-package-that-does-not-exist" }] } });
      expect([status, body.package]).toEqual([404, "bundlejs-package-that-does-not-exist"]);
    });

    it("tells a registry that is down apart from a missing package", async () => {
      open();
      const replay = globalThis.fetch;
      globalThis.fetch = () => Promise.resolve(new Response("busy", { status: 503 }));
      try {
        const { status, body } = await send("/v1/builds", { json: { packages: [{ name: "react" }] } });
        expect([status, body.type]).toEqual([502, "https://bundlejs.com/problems/registry-unavailable"]);
      } finally {
        globalThis.fetch = replay;
      }
    });

    it("hides an unexpected error", async () => {
      open({ execute: () => Promise.reject(new Error("password in a connection string")) });
      const { status, text } = await send("/v1/builds", { json: { source: "export {}" } });
      expect(status).toBe(422);
      expect(text).not.toContain("password");
    });
  });

  describe("a build that takes long", () => {
    it("returns a progress URL, and continues without the client", async () => {
      const gate = Promise.withResolvers<void>();
      open({ wait: 0, execute: async () => (await gate.promise, { state: "done", output: "export {}", modules: [], result: { size: { raw: 9, compressed: 9, compression: "gzip" }, duration: 1, warnings: [] } }) });

      const first = await send("/v1/builds", { json: { source: "export {}" } });
      expect(first.status).toBe(202);
      expect(first.headers.get("location")).toBe(`/v1/builds/${first.body.id}`);
      expect(first.headers.get("retry-after")).toBe("2");
      expect((await send(first.body.links.self)).body.state).toBe("running");
      expect((await send(first.body.links.output)).status).toBe(404);

      gate.resolve();
      while ((await send(first.body.links.self)).body.state === "running");
      expect((await send(first.body.links.output)).text).toBe("export {}");
      expect(builds).toBe(1);
    });

    it("joins equal requests to the build that runs", async () => {
      const gate = Promise.withResolvers<void>();
      open({ execute: async () => (await gate.promise, { state: "done", output: "x", modules: [], result: { size: { raw: 1, compressed: 1, compression: "gzip" }, duration: 1, warnings: [] } }) });
      const requests = Array.from({ length: 20 }, () => send("/v1/builds", { json: { source: "export {}" } }));
      gate.resolve();
      expect((await Promise.all(requests)).map(({ status }) => status)).toEqual(Array(20).fill(200));
      expect(builds).toBe(1);
    });
  });

  describe("links", () => {
    it("gives the same build as a JSON request", async () => {
      open();
      const link = await send("/v1/bundle?q=clsx@2.1.1&exports=clsx&minify=false&compression=brotli");
      const { body } = await send("/v1/builds", { json: { packages: [{ name: "clsx@2.1.1", exports: ["clsx"] }], options: { minify: false, compression: "brotli" } } });
      expect([link.status, link.body]).toEqual([200, body]);
      expect(link.headers.get("cache-control")).toBe("public, max-age=300");
    });

    it("refuses exports for more than one package", async () => {
      open();
      const { status, body } = await send("/v1/bundle?q=clsx,react&exports=clsx");
      expect([status, body.issues[0].path]).toEqual([400, "exports"]);
    });
  });

  describe("invalid requests", () => {
    const invalid: [string, unknown][] = [
      ["an empty body", {}],
      ["packages together with source", { packages: [{ name: "clsx" }], source: "export {}" }],
      ["an unknown option", { source: "export {}", options: { minfy: true } }],
      ["an unknown format", { source: "export {}", options: { format: "umd" } }],
      ["code in a package name", { packages: [{ name: `clsx"; import "evil` }] }],
      ["code in an export name", { packages: [{ name: "clsx", exports: ["a } from 'x'; //"] }] }],
      ["no packages", { packages: [] }],
      ["too many packages", { packages: Array(21).fill({ name: "clsx" }) }],
    ];
    for (const [name, json] of invalid) {
      it(`refuses ${name}, and starts no build`, async () => {
        open();
        const { status, body } = await send("/v1/builds", { json });
        expect([status, body.status, builds]).toEqual([400, 400, 0]);
      });
    }

    it("refuses an unknown query parameter", async () => {
      open();
      expect((await send("/v1/bundle?q=clsx@2.1.1&treeshake=x")).status).toBe(400);
    });

    it("refuses an ID that is not a hash", async () => {
      open();
      expect((await send("/v1/builds/../../secret")).status).toBe(404);
      expect((await send("/v1/builds/abc")).status).toBe(400);
    });

    it("does not know a build that nobody started", async () => {
      open();
      const { status, body } = await send(`/v1/builds/${"0".repeat(64)}`);
      expect([status, body.type]).toEqual([404, "https://bundlejs.com/problems/build-not-found"]);
    });
  });

  describe("administration", () => {
    it("removes a build only with the token", async () => {
      open();
      const { body } = await send("/v1/builds", { json: { source: "export {}" } });
      const remove = (token?: string) => send(body.links.self, { method: "DELETE", headers: token ? { authorization: `Bearer ${token}` } : {} });

      expect([(await remove()).status, (await remove("wrong")).status]).toEqual([401, 401]);
      expect((await send(body.links.self)).status).toBe(200);
      expect((await remove(TOKEN)).status).toBe(204);
      expect((await send(body.links.self)).status).toBe(404);
    });
  });

  describe("contract", () => {
    it("lists each route in OpenAPI", async () => {
      open();
      const { body } = await send("/v1/openapi.json");
      expect(body).toEqual(JSON.parse(JSON.stringify(await document())));
      expect(Object.entries(body.paths).flatMap(([path, methods]) => Object.keys(methods as object).map((method) => `${method} ${path}`)).sort()).toEqual([
        "delete /v1/builds/{id}", "get /v1/badge", "get /v1/builds/{id}", "get /v1/builds/{id}/modules", "get /v1/builds/{id}/output", "get /v1/bundle", "get /v1/engines", "get /v1/openapi.json", "post /v1/builds",
      ]);
    });

    it("matches the saved document, so that a change of the contract is visible in review", async () => {
      open();
      // After an intended change, run `deno task -f @bundle/api openapi`.
      expect(JSON.parse(JSON.stringify(await document()))).toEqual(JSON.parse(await Deno.readTextFile(new URL("../openapi.json", import.meta.url))));
    });

    it("works with the typed client", async () => {
      open();
      const builder = client.create(contract.CreateBuild, { baseUrl: "https://api.test/v1", fetch: (input, init) => api.fetch(new Request(input, init)), maximumDeclarations: 20, maximumRequestBytes: 10_000, maximumResponseBytes: 10_000 });
      const reply = await builder.invoke(contract.CreateBuild.operations[0], { json: { source: "export const a = 1;" } });
      expect(reply.kind).toBe("success");
      if (reply.kind === "success") expect(reply.value.state).toBe("done");
    });

    it("lets a website call it", async () => {
      open();
      expect((await send("/v1/engines")).headers.get("access-control-allow-origin")).toBe("*");
      const preflight = await send("/v1/builds", { method: "OPTIONS" });
      expect([preflight.status, preflight.headers.get("access-control-allow-headers")]).toEqual([204, "authorization, content-type"]);
    });
  });
});
