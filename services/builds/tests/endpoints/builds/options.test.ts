import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { registry } from "../../fixtures/registry.ts";
import { open } from "../../fixtures/service.ts";

const packages = {
  left: { "1.0.0": { source: "export const side = 'left';" } },
  right: { "1.0.0": { source: "export const side = 'right';" } },
};

for (const engine of ["esbuild", "rolldown"]) {
  describe(`options, with ${engine}`, () => {
    /** Build source and return its code. */
    async function output(source: string, options: Record<string, unknown>) {
      const { cache, requests } = registry(packages);
      const api = open(cache);
      const build = await (await api.post({ source, options: { engine, minify: false, ...options } })).json();
      if (build.state !== "done") throw new Error(JSON.stringify(build));
      const read = async (path: string) => await (await api.get(`/v1/builds/${build.id}/files/${path}`)).text();
      return { build, requests, read, code: await read("index.js"), [Symbol.asyncDispose]: () => api[Symbol.asyncDispose]() };
    }

    it("alias replaces a package", async () => {
      await using found = await output(`export * from "left";`, { alias: { left: "right" } });
      expect(found.code).toContain("right");
      expect(found.code).not.toContain(`"left"`);
    });

    it("define replaces a name, and keeps production mode", async () => {
      await using found = await output(`export const a = [__FLAG__, process.env.NODE_ENV];`, { define: { __FLAG__: "42" } });
      expect(found.code).toMatch(/\[\s*42,\s*"production"\s*\]/u);
    });

    it("jsx automatic imports from the chosen package", async () => {
      await using found = await output(`export const a = <b />;`, { jsx: "automatic", jsxImportSource: "preact", external: ["preact"] });
      expect(found.code).toContain(`preact/jsx-runtime`);
    });

    it("a source map is a file, and does not change the size", async () => {
      const source = `export const answer = 6 * 7;`;
      await using mapped = await output(source, { sourcemap: true });
      expect(mapped.build.size.raw).toBe(mapped.code.length);
      expect(mapped.build.files.map(({ path }: { path: string }) => path).sort()).toEqual(["index.js", "index.js.map"]);
      expect(JSON.parse(await mapped.read("index.js.map")).version).toBe(3);
    });

    it("CSS is a file, and counts in the size", async () => {
      const { cache } = registry({ styled: { "1.0.0": { source: `import "./index.js.css"; export const a = 1;` } } });
      await using api = open(cache);
      const build = await (await api.post({ source: `import "data:text/css,a{color:red}"; export const a = 1;`, options: { engine } })).json();
      if (build.state !== "done") throw new Error(JSON.stringify(build));
      const css = await api.get(`/v1/builds/${build.id}/files/index.css`);
      expect([css.headers.get("content-type"), (await css.text()).trim()]).toEqual(["text/css; charset=UTF-8", "a{color:red}"]);
      const total = build.files.reduce((sum: number, { bytes }: { bytes: number }) => sum + bytes, 0);
      expect(build.size.raw).toBe(total);
    });

    it("registry chooses who knows the versions, and sends the files too", async () => {
      await using found = await output(`export * from "left";`, { registry: "https://npm.example.com" });
      const hosts = found.requests.map((url) => new URL(url).hostname);
      // A CDN only has the packages of npm. Another package with the same name there would get into the build
      expect([...new Set(hosts)]).toEqual(["npm.example.com"]);
    });

    it("cdn chooses who sends the files", async () => {
      const seen: string[] = [];
      const cache = new FetchCache({
        fetch: (input) => {
          const url = new URL(String(input instanceof Request ? input.url : input));
          seen.push(url.hostname);
          if (url.pathname.endsWith("package.json") || /\/1\.0\.0$/u.test(url.pathname)) return Promise.resolve(Response.json({ name: "left", version: "1.0.0", main: "index.js" }));
          if (url.hostname === "registry.npmjs.org") return Promise.resolve(Response.json({ versions: { "1.0.0": {} }, "dist-tags": { latest: "1.0.0" } }));
          return Promise.resolve(new Response("export const side = 1;", { headers: { "content-type": "text/javascript" } }));
        },
      });
      await using api = open(cache);
      expect((await api.get(`/v1/builds?q=left&engine=${engine}&cdn=esm.sh`)).status).toBe(200);
      expect(seen).toContain("esm.sh");
      expect(seen).not.toContain("unpkg.com");
    });
  });
}

describe("compression", () => {
  it("uses the type and the quality of the request", async () => {
    const source = Array.from({ length: 200 }, (_, index) => `export const value${index} = "${index * 31}";`).join("\n");
    const sizes: number[] = [];
    await using api = open(registry(packages).cache);
    for (const quality of [1, 11]) {
      const { size } = await (await api.post({ source, options: { compression: "brotli", quality } })).json();
      expect(size.compression).toBe("brotli");
      sizes.push(size.compressed);
    }
    expect(sizes[1]).toBeLessThan(sizes[0]!);
    expect((await api.get("/v1/builds?q=left&compression=brotli&quality=12")).status).toBe(400);
  });
});

describe("a file without a version", () => {
  const cache = () => new FetchCache({ fetch: () => Promise.resolve(new Response("export const a = 1;", { headers: { "content-type": "text/javascript" } })) });

  it("builds from a URL in a link, with its plus sign", async () => {
    await using api = open(cache());
    const build = await (await api.get("/v1/builds?q=https://cdn.example.com/npm/a/+esm")).json();
    expect([build.state, build.packages]).toEqual(["done", ["https://cdn.example.com/npm/a/+esm"]]);
  });

  it("refuses an address in the network of the server", async () => {
    await using api = open(cache());
    expect((await api.get("/v1/builds?q=https://169.254.169.254/latest")).status).toBe(400);
  });
});
