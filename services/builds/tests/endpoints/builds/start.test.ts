import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { registry } from "../../fixtures/registry.ts";
import { open } from "../../fixtures/service.ts";

const packages = {
  react: { "18.2.0": { source: "export const version = 'eighteen';" }, "19.2.0": { source: "export const version = 'nineteen-two';" }, "19.3.1": { source: "export const version = 'nineteen-three';" } },
  "react-dom": { "19.2.0": { peers: { react: "^19.2.0" }, source: "import { version } from 'react'; export const dom = 'dom ' + version;" } },
  clsx: { "1.2.1": { source: "export const clsx = () => 'one'; export default clsx;" }, "2.1.1": { source: "export const clsx = () => 'two'; export default clsx;" } },
  // No default export, so only the names can keep the second version in the bundle
  named: { "1.0.0": { source: "export const name = 'first';" }, "2.0.0": { source: "export const name = 'second';" } },
};

/** Start a build and read its output. */
async function output(api: ReturnType<typeof open>, path: string): Promise<string> {
  const reply = await api.get(path);
  expect(reply.status).toBe(200);
  return await (await api.get((await reply.json()).links.output)).text();
}

for (const engine of ["esbuild", "rolldown"]) {
  describe(`versions follow npm, with ${engine}`, () => {
    it("one React for the request and react-dom", async () => {
      await using api = open(registry(packages).cache);
      const code = await output(api, `/v1/builds?q=react@19.2.0,react-dom@19.2.0&engine=${engine}`);
      expect(code).toContain("nineteen-two");
      expect(code).not.toContain("nineteen-three");
    });

    it("the newest React that react-dom accepts, when the request does not name one", async () => {
      await using api = open(registry(packages).cache);
      expect(await output(api, `/v1/builds?q=react-dom@19.2.0&engine=${engine}`)).toContain("nineteen-three");
    });

    it("the same rule for source code", async () => {
      await using api = open(registry(packages).cache);
      const reply = await api.post({ source: `export * from "react@19.2.0"; export * from "react-dom";`, options: { engine } });
      const build = await reply.json();
      expect(build.packages).toEqual(["react@19.2.0", "react-dom@19.2.0"]);
      expect(await (await api.get(build.links.output)).text()).not.toContain("nineteen-three");
    });

    it("React 18 with React DOM 19 is refused, and starts no build", async () => {
      await using api = open(registry(packages).cache, { execute: () => Promise.reject(new Error("started")) });
      const reply = await api.get(`/v1/builds?q=react@18.2.0,react-dom@19.2.0&engine=${engine}`);
      expect(reply.status).toBe(422);
      expect(await reply.json()).toMatchObject({
        type: "https://bundlejs.com/problems/package-conflict",
        messages: ["react-dom@19.2.0 needs react@^19.2.0, but the request has react@18.2.0."],
      });
    });

    it("two versions of one package build together", async () => {
      await using api = open(registry(packages).cache);
      const code = await output(api, `/v1/builds?q=clsx@2.1.1,clsx@1.2.1&engine=${engine}`);
      expect(code).toContain("one");
      expect(code).toContain("two");

      const named = await output(api, `/v1/builds?q=named@2.0.0,named@1.0.0&engine=${engine}`);
      expect(named).toContain("first");
      expect(named).toContain("second");
    });
  });
}

describe("a request that cannot work says why", () => {
  for (const format of ["esm", "cjs", "iife", "esm&engine=rolldown", "cjs&engine=rolldown"]) {
    it(`an export that does not exist, as ${format}`, async () => {
      await using api = open(registry(packages).cache);
      const reply = await api.get(`/v1/builds?q=clsx&exports=clsx,nope&format=${format}`);
      expect(reply.status).toBe(422);
      expect((await reply.json()).messages.join()).toMatch(/No matching export|is not exported/u);
    });
  }

  const cases = [
    ["/v1/builds?q=no-such-package", 404, "package-not-found"],
    ["/v1/builds?q=clsx@99", 404, "package-not-found"],
    ["/v1/builds?q=broken", 502, "registry-unavailable"],
    ["/v1/builds?q=clsx,react&exports=clsx", 400, "invalid-link"],
    ["/v1/builds?q=clsx&target=nope", 400, "invalid-link"],
  ] as const;
  for (const [path, status, type] of cases) {
    it(`${path} → ${status} ${type}`, async () => {
      await using api = open(registry(packages, { down: ["broken"] }).cache);
      const reply = await api.get(path);
      expect(reply.status).toBe(status);
      expect((await reply.json()).type).toBe(`https://bundlejs.com/problems/${type}`);
    });
  }

  for (const path of ["/v1/builds?q=clsx&compression=nope", "/v1/builds?q=clsx&format=wrong"]) {
    it(`${path} → 400, without a stack trace`, async () => {
      await using api = open(registry(packages).cache);
      const reply = await api.get(path);
      expect(reply.status).toBe(400);
      expect(await reply.text()).not.toMatch(/stack|\bat .*:\d+:\d+/u);
    });
  }

  it("a mistake in the source", async () => {
    await using api = open(registry(packages).cache);
    const reply = await api.post({ source: "export const = 1" });
    expect(reply.status).toBe(422);
    expect((await reply.json()).messages.join()).toMatch(/Expected identifier|Unexpected token/u);
  });
});

describe("a build", () => {
  it("has the same ID for a link and a POST, and runs once", async () => {
    let runs = 0;
    await using api = open(registry(packages).cache, {
      execute: () => {
        runs++;
        return Promise.resolve({
          state: "done",
          artifacts: { output: "", files: {}, modules: [], warnings: [], metafile: {}, analysis: "" },
          result: { files: [], size: { raw: 1, compressed: 1, compression: "gzip" }, install: { bytes: 0, packages: [] }, duration: 1, warnings: 0 },
        });
      },
    });
    const link = await (await api.get("/v1/builds?q=clsx@2")).json();
    const post = await (await api.post({ packages: [{ name: "clsx@2.1.1" }] })).json();
    expect(link.id).toBe(post.id);
    expect(runs).toBe(1);
  });

  it("continues after the wait, and links to its progress", async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    await using api = open(registry(packages).cache, {
      wait: 0,
      execute: async () => {
        await promise;
        return { state: "failed", messages: ["late"] };
      },
    });
    const reply = await api.get("/v1/builds?q=clsx");
    expect(reply.status).toBe(202);
    const self = reply.headers.get("location")!;
    expect(await (await api.get(self)).json()).toMatchObject({ state: "running" });
    resolve();
    await new Promise((done) => setTimeout(done));
    expect(await (await api.get(self)).json()).toMatchObject({ state: "failed", messages: ["late"] });
  });

  it("lists its modules, largest first", async () => {
    await using api = open(registry(packages).cache);
    const { links } = await (await api.get("/v1/builds?q=react@19.2.0,react-dom")).json();
    const { modules } = await (await api.get(links.modules)).json();
    expect(modules.map((module: { package: string }) => module.package).sort()).toEqual(["react-dom@19.2.0", "react@19.2.0"]);
    expect(modules[0].bytes).toBeGreaterThanOrEqual(modules[1].bytes);
  });

  it("is 404 when nobody built it", async () => {
    await using api = open(registry(packages).cache);
    for (const path of ["", "/output", "/modules"]) {
      expect((await api.get(`/v1/builds/${"0".repeat(64)}${path}`)).status).toBe(404);
    }
  });
});
