import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { TarStream } from "@bundle/utils/tar";
import { create } from "@bundle/packages/handlers";

const MB = 1024 * 1024;

/** Pack files in the way of `npm pack`, but the caller chooses the top folder. */
function pack(files: Record<string, Uint8Array<ArrayBuffer>>): Promise<Uint8Array<ArrayBuffer>> {
  const entries = Object.entries(files).map(([path, content]) => ({
    type: "file" as const, path, size: content.length, readable: new Response(content).body!,
  }));
  return new Response(ReadableStream.from(entries).pipeThrough(new TarStream()).pipeThrough(new CompressionStream("gzip"))).bytes();
}
const text = (value: string) => new TextEncoder().encode(value);

const archive = await pack({
  "react/package.json": text('{"name":"react","version":"19.1.0"}'),
  "react/index.js": text("export const a = 1;"),
  "react/dist/types.d.ts": text("export {};"),
  "react/LICENSE": text("MIT"),
  "react/page.html": text("<script>alert(1)</script>"),
  "react/data": new Uint8Array([1, 0, 2]),
});

/** 65 kB that unpack to more than the limit. */
const bomb = await pack({ "a/zeros": new Uint8Array(65 * MB) });

/** The service on a registry in memory, with one package that has two versions. */
async function get(path: string, { tarball = archive, status = 200, unpackedSize = 100 } = {}) {
  const requests: string[] = [];
  const answer = (input: RequestInfo | URL) => {
    const url = String(input);
    requests.push(url);
    if (!/\/react(\/|$)/u.test(url)) return new Response("no", { status: 404 });
    if (url.endsWith(".tgz")) return new Response(tarball, { status });
    const release = { name: "react", dist: { tarball: "https://registry.npmjs.org/react/-/react.tgz", unpackedSize } };
    if (/\d$/u.test(url)) return Response.json(release);
    return Response.json({ versions: { "19.0.0": release, "19.1.0": release }, "dist-tags": { latest: "19.1.0" } });
  };
  const cache = new FetchCache({ fetch: (input) => Promise.resolve(answer(input)) });
  await using service = create({ cache });
  const reply = await service.fetch(new Request(`https://packages.internal/v1/packages/${path}`));
  return { reply, body: await reply.bytes(), requests };
}
const json = (body: Uint8Array) => JSON.parse(new TextDecoder().decode(body));

describe("GET /v1/packages/:name/:version", () => {
  it("lists the files, and says which version it found", async () => {
    const { reply, body } = await get("react/19");
    expect(reply.headers.get("cache-control")).toBe("public, max-age=300");
    expect(json(body)).toEqual({
      name: "react",
      version: "19.1.0",
      size: 95,
      manifest: { name: "react", version: "19.1.0" },
      files: [
        { path: "LICENSE", bytes: 3 },
        { path: "data", bytes: 3 },
        { path: "dist/types.d.ts", bytes: 10 },
        { path: "index.js", bytes: 19 },
        { path: "package.json", bytes: 35 },
        { path: "page.html", bytes: 25 },
      ],
    });
  });

  it("can be kept for a day when the version is exact", async () => {
    expect((await get("react/19.1.0")).reply.headers.get("cache-control")).toBe("public, max-age=86400");
  });

  for (const [name, path, options, status, type] of [
    ["an unknown package", "nope/1", {}, 404, "package-not-found"],
    ["an unknown version", "react/99", {}, 404, "package-not-found"],
    ["a registry that is down", "react/19", { status: 500 }, 502, "registry-unavailable"],
    ["a package that says it is too large", "react/19", { unpackedSize: 65 * MB }, 422, "package-too-large"],
    ["an archive that is larger than it says", "react/19", { tarball: bomb }, 422, "package-too-large"],
  ] as const) {
    it(`refuses ${name}`, async () => {
      const { reply, body } = await get(path, options);
      expect([reply.status, json(body).type]).toEqual([status, `https://bundlejs.com/problems/${type}`]);
    });
  }

  for (const path of ["..%2F..%2Fetc/1", "react%3Fx/1", ".hidden/1", "react/1%2F2"]) {
    it(`does not send ${path} to a registry`, async () => {
      const { reply, requests } = await get(path);
      expect([reply.status, requests]).toEqual([400, []]);
    });
  }
});

describe("GET /v1/packages/:name/:version/files/:path", () => {
  for (const [path, type] of [
    ["index.js", "text/javascript; charset=UTF-8"],
    // The media type list says video
    ["dist%2Ftypes.d.ts", "text/plain; charset=UTF-8"],
    ["LICENSE", "text/plain; charset=UTF-8"],
    ["data", "application/octet-stream"],
  ] as const) {
    it(`sends ${path} as ${type}`, async () => {
      const { reply } = await get(`react/19/files/${path}`);
      expect([reply.status, reply.headers.get("content-type")]).toEqual([200, type]);
    });
  }

  it("does not change a file", async () => {
    expect((await get("react/19/files/data")).body).toEqual(new Uint8Array([1, 0, 2]));
  });

  it("stops the scripts of a page that someone published", async () => {
    const { reply } = await get("react/19/files/page.html");
    expect(reply.headers.get("content-security-policy")).toBe("sandbox");
    expect(reply.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("says that a file does not exist", async () => {
    const { reply, body } = await get("react/19/files/nope.js");
    expect([reply.status, json(body).type]).toEqual([404, "https://bundlejs.com/problems/file-not-found"]);
  });
});
