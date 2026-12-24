import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { create } from "@bundle/badges/handlers";

const done = { state: "done", size: { raw: 12_345, compressed: 4_210, compression: "gzip" }, added: "later" };
const problem = (status: number, title: string) => Response.json({ type: "x", title, status }, { status });

/** The badge for a query, when the builds service gives this reply. */
async function draw(query: string, reply: Response = Response.json(done)) {
  const seen: URL[] = [];
  await using service = create({ builds: (request) => (seen.push(new URL(request.url)), reply) });
  const response = await service.fetch(new Request(`https://badges.internal/v1/badge?${query}`));
  const image = await response.text();
  return { response, image, title: /<title>(.*)<\/title>/u.exec(image)?.[1], cache: response.headers.get("cache-control"), seen };
}

describe("GET /v1/badge", () => {
  it("shows the compressed size", async () => {
    const { response, title, cache } = await draw("q=react");
    expect([response.status, response.headers.get("content-type"), title, cache])
      .toEqual([200, "image/svg+xml", "bundlejs: 4.21 kB (gzip)", "public, max-age=300"]);
  });

  it("shows the raw size, and another label", async () => {
    expect((await draw("q=react&size=raw&label=size")).title).toBe("size: 12.3 kB");
  });

  it("asks for the build that the query describes", async () => {
    const { seen } = await draw("q=react%2Cvue%403&engine=rolldown&format=cjs&label=a&size=raw");
    expect(seen.map(({ pathname, searchParams }) => [pathname, Object.fromEntries(searchParams)]))
      .toEqual([["/v1/builds", { q: "react,vue@3", engine: "rolldown", format: "cjs" }]]);
  });

  for (const [name, reply, title, cache] of [
    ["a build that runs", new Response("{}", { status: 202 }), "building", "no-cache"],
    ["a registry that is down", problem(502, "Registry unavailable"), "registry unavailable", "no-cache"],
    ["a reply that is not JSON", new Response("<html>", { status: 500 }), "unavailable", "no-cache"],
    ["an unknown package", problem(404, "Package not found"), "package not found", "public, max-age=300"],
    ["a failed build", problem(422, "Build failed"), "build failed", "public, max-age=300"],
  ] as const) {
    // A README shows a broken image for any other status
    it(`is an image for ${name}`, async () => {
      const badge = await draw("q=react", reply);
      expect([badge.response.status, badge.title, badge.cache]).toEqual([200, `bundlejs: ${title}`, cache]);
    });
  }

  it("does not let a label add markup", async () => {
    const { image } = await draw(`q=react&label=${encodeURIComponent(`"/><script>alert(1)</script>`)}`);
    expect(image).not.toContain("<script");
    expect(image).not.toContain(`label=""`);
  });
});
