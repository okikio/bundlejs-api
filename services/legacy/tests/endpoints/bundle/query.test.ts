import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";

import * as endpoint from "@okikio/server/endpoint";
import * as service from "@okikio/server/service";

import { Summary } from "@bundle/legacy/endpoints/bundle";

/** Runs the real parser of `GET /` and returns what a handler receives. */
async function parse(search: string, headers?: HeadersInit): Promise<Response> {
  const Only = service.define({ id: "legacy-query", path: "/", endpoints: [Summary] });
  const compiled = service.compile(service.implement(Only, {
    // `endpoint.get` 0.1.4 drops `rawResponse: true` from the type, so a raw response needs the cast
    endpoints: [endpoint.handler(Summary, ({ input }) => Response.json(input.query) as never)],
  }));
  await using runtime = service.create(compiled, { host: {} });
  const reply = await runtime.fetch(new Request(`https://legacy.internal/${search}`, { headers }));
  return new Response(await reply.text(), reply);
}

describe("old query strings still parse", () => {
  const cases: [name: string, search: string, expected: unknown][] = [
    ["a flag without a value is empty text", "?badge&png", { badge: "", png: "" }],
    ["the first of a repeated parameter counts", "?q=react&q=vue", { q: "react" }],
    ["unknown parameters are allowed", "?q=react&utm_source=x", { q: "react" }],
    ["no query at all", "", {}],
  ];
  for (const [name, search, expected] of cases) {
    it(name, async () => {
      const reply = await parse(search);
      expect(reply.status).toBe(200);
      expect(await reply.json()).toEqual(expected);
    });
  }

  it("a share link of 100 KB", async () => {
    const share = "N".repeat(100 * 1024);
    const reply = await parse(`?share=${share}`);
    expect(reply.status).toBe(200);
    expect((await reply.json()).share).toHaveLength(share.length);
  });

  // The old API never looked at `Accept`
  it("any Accept header", async () => {
    expect((await parse("?q=react", { Accept: "text/plain" })).status).toBe(200);
  });
});
