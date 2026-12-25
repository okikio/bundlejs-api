import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { registry } from "../../fixtures/registry.ts";
import { open } from "../../fixtures/service.ts";

const packages = {
  small: { "1.0.0": { source: "export const small = 's';" } },
  large: { "2.0.0": { source: `import { small } from "small"; export const large = small + "${"x".repeat(300)}";` } },
};

for (const engine of ["esbuild", "rolldown"]) {
  describe(`views of one build, with ${engine}`, () => {
    /** Build once and read every view through the links of the reply. */
    async function views(source = `export * from "large"; if (typeof 1 === "nope") console.log(1);`) {
      const api = open(registry(packages).cache);
      const build = await (await api.post({ source, options: { engine, minify: false } })).json();
      return { build, read: (name: string) => api.get(build.links[name]), [Symbol.asyncDispose]: () => api[Symbol.asyncDispose]() };
    }

    it("the build has its engine and the install size", async () => {
      await using found = await views();
      expect(found.build.engine.name).toBe(engine);
      // `unpackedSize` is 100 for each package in this registry
      expect(found.build.install).toEqual({ bytes: 200, packages: expect.arrayContaining([{ package: "small@1.0.0", bytes: 100 }, { package: "large@2.0.0", bytes: 100 }]) });
    });

    it("modules and analysis agree about the largest module", async () => {
      await using found = await views();
      const { modules } = await (await found.read("modules")).json();
      expect(modules[0]).toMatchObject({ package: "large@2.0.0", path: "index.js" });
      expect(modules[0].bytes).toBeGreaterThan(300);

      const analysis = await found.read("analysis");
      expect(analysis.headers.get("content-type")).toContain("text/plain");
      const rows = (await analysis.text()).split("\n").filter((row) => /[├└]/u.test(row));
      expect(rows[0]).toContain("large@2.0.0");
    });

    it("the metafile has the format of esbuild", async () => {
      await using found = await views();
      const reply = await found.read("metafile");
      expect(reply.headers.get("content-type")).toContain("application/json");
      const { inputs, outputs } = await reply.json();
      expect(Object.keys(inputs).some((path) => path.endsWith("large@2.0.0/index.js"))).toBe(true);
      expect(Object.values<{ bytes: number }>(outputs)[0]!.bytes).toBe(found.build.size.raw);
    });

    it("the source is what the engine got", async () => {
      await using found = await views("export const a = 1;");
      expect(await (await found.read("source")).json()).toEqual({ entry: "/index.tsx", files: { "/index.tsx": "export const a = 1;" } });
    });
  });
}

describe("warnings", () => {
  for (const engine of ["esbuild", "rolldown"]) {
    it(`say where they come from, with ${engine}`, async () => {
      await using api = open(registry(packages).cache);
      const build = await (await api.post({ source: `export const a = 1;\nexport const b = eval("a");`, options: { engine } })).json();
      expect(build.warnings).toBe(1);
      const { warnings } = await (await api.get(build.links.warnings)).json();
      expect(warnings).toEqual([{ text: expect.stringMatching(/^Us(e|ing) (of )?direct .?eval/iu), path: "/index.tsx", line: 2, column: 17 }]);
    });
  }
});

describe("engines", () => {
  it("lists the engines of the host", async () => {
    await using api = open(registry(packages).cache);
    const { engines } = await (await api.get("/v1/engines")).json();
    expect(engines.map(({ name }: { name: string }) => name)).toEqual(["esbuild", "rolldown"]);
  });

  it("refuses a version that the host does not run, and accepts a range that it does", async () => {
    await using api = open(registry(packages).cache);
    expect((await api.get("/v1/builds?q=small&engine=esbuild@0.20")).status).toBe(501);
    const [exact, range] = await Promise.all(["esbuild", "esbuild@>=0.20"].map(async (engine) => (await api.get(`/v1/builds?q=small&engine=${engine}`)).json()));
    expect(range.id).toBe(exact.id);
  });

  it("uses rolldown when the request names no engine", async () => {
    await using api = open(registry(packages).cache);
    const { engine } = await (await api.get("/v1/builds?q=small")).json();
    expect(engine.name).toBe("rolldown");
  });

  it("refuses an engine that the host does not run", async () => {
    await using api = open(registry(packages).cache, { engines: ["esbuild"] });
    const reply = await api.get("/v1/builds?q=small&engine=rolldown");
    expect(reply.status).toBe(501);
    expect((await reply.json()).type).toBe("https://bundlejs.com/problems/engine-unavailable");
  });
});
