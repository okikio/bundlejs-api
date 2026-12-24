import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";

import * as gateway from "@okikio/server/gateway";

import { create, ProductDefinition, type ServicesType } from "@bundle/gateway";

type NameType = keyof ServicesType;

/** A gateway in front of services that only record what reached them. */
function open(reply: () => Response = () => new Response("ok", { headers: { "Cache-Control": "max-age=30" } })) {
  const seen: { name: NameType; request: Request }[] = [];
  const service = (name: NameType) => (request: Request) => {
    seen.push({ name, request });
    return reply();
  };
  const services: ServicesType = {
    builds: service("builds"),
    packages: service("packages"),
    badges: service("badges"),
    legacy: service("legacy"),
  };
  const app = create(services);
  return { seen, get: (path: string, init?: RequestInit) => app.fetch(new Request(`https://api.test${path}`, init)) };
}

const id = "0".repeat(64);

describe("each URL has one owner", () => {
  const owners: Record<NameType, string[]> = {
    builds: ["/v1/builds?q=react", `/v1/builds/${id}`, `/v1/builds/${id}/output`, `/v1/builds/${id}/files/index.css`, `/v1/builds/${id}/modules`, `/v1/builds/${id}/analysis`,
      `/v1/builds/${id}/metafile`, `/v1/builds/${id}/warnings`, `/v1/builds/${id}/source`, "/v1/engines"],
    packages: ["/v1/packages/react/19", "/v1/packages/@scope%2Fname/latest/files/dist%2Findex.js"],
    badges: ["/v1/badge?q=react", "/v1/badge.png?q=react&scale=2"],
    // Sections 1 and 2 of the behavior document
    legacy: [
      "/", "/file", "/raw", "/warnings", "/metafile", "/analysis", "/analyze",
      "/badge", "/badge/raster", "/badge-raster",
      "/no-cache", "/clear-cache", "/delete-cache", "/clear-all-cache-123",
      "/favicon.ico", "/apple-touch-icon.png", "/apple-touch-icon-precomposed.png",
      "/sw.js", "/robots.txt", "/llms.txt", "/.well-known/openapi.yaml",
    ],
  };
  for (const [name, paths] of Object.entries(owners)) {
    for (const path of paths) {
      it(`${path} → ${name}`, async () => {
        const { seen, get } = open();
        expect((await get(path)).status).toBe(200);
        expect(seen.map((call) => call.name)).toEqual([name]);
        // The service must see the URL that the client sent
        const { pathname, search } = new URL(seen[0]!.request.url);
        expect(pathname + search).toBe(path);
      });
    }
  }

  it("POST /v1/builds → builds, with its body", async () => {
    const { seen, get } = open();
    await get("/v1/builds", { method: "POST", body: '{"source":"1"}' });
    expect(seen[0]!.name).toBe("builds");
    expect(await seen[0]!.request.text()).toBe('{"source":"1"}');
  });
});

describe("HEAD", () => {
  it("reaches the owner and has no body", async () => {
    const { seen, get } = open();
    const reply = await get("/badge?q=react", { method: "HEAD" });
    expect(seen[0]!.request.method).toBe("HEAD");
    expect(await reply.text()).toBe("");
  });
});

describe("unknown URLs", () => {
  it("build like / on old paths", async () => {
    const { seen, get } = open();
    await get("/some/path?q=react&treeshake=[{+useState+}]");
    expect(seen[0]!.name).toBe("legacy");
    const url = new URL(seen[0]!.request.url);
    expect(url.pathname).toBe("/");
    expect(url.search).toBe("?q=react&treeshake=[{+useState+}]");
  });

  for (const path of ["/v1", "/v1/nope?q=react", "/v2/builds", "/.well-known/a/b"]) {
    it(`${path} is 404 and starts no build`, async () => {
      const { seen, get } = open();
      const reply = await get(path);
      expect(reply.status).toBe(404);
      expect(reply.headers.get("content-type")).toContain("application/problem+json");
      expect(seen).toEqual([]);
    });
  }
});

describe("headers", () => {
  it("keep the cache time of every service", async () => {
    const compiled = gateway.compile(ProductDefinition);
    expect(compiled.routes.filter((route) => route.cache.mode !== "pass-through")).toEqual([]);
    const { get } = open();
    expect((await get("/badge?q=react")).headers.get("cache-control")).toBe("max-age=30");
  });

  it("send the token only to /clear-all-cache-123", async () => {
    const { seen, get } = open();
    const headers = { Authorization: "Bearer secret", Cookie: "session=1" };
    await get("/clear-all-cache-123", { headers });
    await get("/?q=react", { headers });
    expect(seen.map((call) => call.request.headers.get("authorization"))).toEqual(["Bearer secret", null]);
    expect(seen.map((call) => call.request.headers.get("cookie"))).toEqual([null, null]);
  });

  it("let any website read a reply", async () => {
    const { get } = open();
    const headers = { Origin: "https://example.com" };
    expect((await get("/v1/engines", { headers })).headers.get("access-control-allow-origin")).toBe("*");
    // A shared cache can store this reply, and give it to a website later
    expect((await get("/v1/engines")).headers.get("access-control-allow-origin")).toBe("*");
    const preflight = { ...headers, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" };
    expect((await get("/v1/builds", { method: "OPTIONS", headers: preflight })).status).toBe(204);
  });

  it("keep a redirect to another site", async () => {
    const location = "https://bundlejs.com/favicon/favicon-api.ico";
    const { get } = open(() => new Response(null, { status: 302, headers: { Location: location } }));
    expect((await get("/favicon.ico")).headers.get("location")).toBe(location);
  });
});

describe("GET /openapi.json", () => {
  it("describes every public URL and marks the old ones", async () => {
    const { seen, get } = open();
    // deno-lint-ignore no-explicit-any
    const document: any = await (await get("/openapi.json")).json();
    expect(seen).toEqual([]);
    expect(Object.keys(document.paths).sort()).toEqual([
      "/", "/analysis", "/analyze", "/badge", "/badge-raster", "/badge/raster", "/clear-all-cache-123", "/clear-cache",
      "/delete-cache", "/file", "/metafile", "/no-cache", "/raw",
      "/v1/badge", "/v1/badge.png", "/v1/builds", "/v1/builds/{id}", "/v1/builds/{id}/analysis", "/v1/builds/{id}/files/{path}", "/v1/builds/{id}/metafile",
      "/v1/builds/{id}/modules", "/v1/builds/{id}/output", "/v1/builds/{id}/source", "/v1/builds/{id}/warnings", "/v1/engines",
      "/v1/packages/{name}/{version}", "/v1/packages/{name}/{version}/files/{path}",
      "/warnings",
    ]);
    for (const [path, methods] of Object.entries<Record<string, { deprecated?: boolean }>>(document.paths)) {
      for (const operation of Object.values(methods)) {
        expect([path, operation.deprecated ?? false]).toEqual([path, !path.startsWith("/v1/")]);
      }
    }
    expect(document.paths["/clear-all-cache-123"].get.security).toEqual([{ administrator: [] }]);
  });
});
