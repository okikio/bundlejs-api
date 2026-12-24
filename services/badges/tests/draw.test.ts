import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { create } from "@bundle/badges/handlers";
import { png } from "./fixtures.ts";

const done = { state: "done", size: { raw: 12_345, compressed: 4_210, compression: "gzip" }, added: "later" };
const problem = (status: number, title: string) => Response.json({ type: "x", title, status }, { status });

/** The badge for a query, when the builds service gives this reply. */
async function draw(query: string, reply: Response = Response.json(done)) {
  const seen: URL[] = [];
  await using service = create({ builds: (request) => (seen.push(new URL(request.url)), reply), png });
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

describe("GET /v1/badge.png", () => {
  /** Width and height from the header of a PNG file. */
  async function raster(query: string, reply = Response.json(done)) {
    await using service = create({ builds: () => reply, png });
    const response = await service.fetch(new Request(`https://badges.internal/v1/badge.png?${query}`));
    const bytes = await response.bytes();
    const header = new DataView(bytes.buffer, bytes.byteOffset);
    return { response, bytes, size: [header.getUint32(16), header.getUint32(20)] };
  }

  it("has the size of the SVG, times the scale", async () => {
    const { image } = await draw("q=react");
    const width = Number(/width="(\d+)"/u.exec(image)![1]);
    const { response, bytes, size } = await raster("q=react");
    expect([response.status, response.headers.get("content-type")]).toEqual([200, "image/png"]);
    expect(Array.from(bytes.subarray(1, 4))).toEqual(Array.from(new TextEncoder().encode("PNG")));
    expect(size).toEqual([width, 20]);
    expect((await raster("q=react&scale=3")).size).toEqual([3 * width, 60]);
  });

  it("shows text, also when the server has no fonts", async () => {
    // Same number of letters, so only the shapes of the letters can differ
    const [one, two] = await Promise.all(["aaaa", "bbbb"].map((label) => raster(`q=react&label=${label}`)));
    expect(one!.bytes).not.toEqual(two!.bytes);
  });

  it("is an image for a failed build too", async () => {
    const { response } = await raster("q=react", problem(422, "Build failed"));
    expect([response.status, response.headers.get("cache-control")]).toEqual([200, "public, max-age=300"]);
  });
});
