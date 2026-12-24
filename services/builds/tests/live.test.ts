/** Real packages from the real registries. Fails when a source changes something that a build depends on. */
import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { esbuildVersions } from "@bundle/core/engine/esbuild/versions";
import { open } from "./fixtures/service.ts";

const cache = new FetchCache();

/** Build a link, and return the reply with the largest module. */
async function build(query: string) {
  await using api = open(cache, { wait: 120_000, sources: [esbuildVersions(cache)] });
  const reply = await api.get(`/v1/builds?${query}`);
  const body = await reply.json();
  if (reply.status !== 200) return { status: reply.status, body, code: "", largest: undefined };
  const { modules } = await (await api.get(body.links.modules)).json();
  return { status: 200, body, code: await (await api.get(body.links.output)).text(), largest: modules[0]?.package };
}

for (const engine of ["esbuild", "rolldown"]) {
  describe(`live, with ${engine}`, () => {
    for (const [query, largest] of [
      ["q=react@19.2.0,react-dom@19.2.0/client", "react-dom@19.2.0"],
      ["q=clsx@2.1.1,clsx@1.2.1", /^clsx@/],
      ["q=three@0.170.0", "three@0.170.0"],
      // Each source in section 6 of the behavior document
      ["q=unpkg:clsx@2.1.1", "clsx@2.1.1"],
      ["q=esm.sh:clsx@2.1.1", "clsx@2.1.1"],
      ["q=esm:clsx@2.1.1", "clsx@2.1.1"],
      ["q=jsdelivr:clsx@2.1.1", "clsx@2.1.1"],
      ["q=esm.run:clsx@2.1.1", "clsx@2.1.1"],
      ["q=skypack:clsx@2.1.1", "clsx@2.1.1"],
      ["q=npm:clsx@2.1.1", "clsx@2.1.1"],
      ["q=clsx@2.1.1&cdn=npm", "clsx@2.1.1"],
      ["q=clsx@2.1.1&cdn=https://esm.sh", "clsx@2.1.1"],
      ["q=jsr:@std/bytes@1.0.6", "jsr:@std/bytes@1.0.6"],
      ["q=github:lukeed/clsx/master/src/index.js", "github:lukeed/clsx@master"],
      ["q=jsdelivr.gh:lukeed/clsx@v2.1.1/src/index.js", "github:lukeed/clsx@v2.1.1"],
      ["q=deno:std@0.224.0/bytes/concat.ts", "std@0.224.0"],
      ["q=https://pkg.pr.new/@tanstack/react-query@7988", /./],
      ["q=https://registry.npmjs.org/clsx/-/clsx-2.1.1.tgz", "clsx@2.1.1"],
      ["q=https://cdn.jsdelivr.net/npm/clsx@2.1.1/%2Besm", "clsx@2.1.1"],
      ["q=https://esm.sh/clsx@2.1.1?target=es2022", "clsx@2.1.1"],
    ] as const) {
      it(query, async () => {
        const found = await build(`${query}&engine=${engine}`);
        expect([found.status, found.body.messages ?? found.body.detail]).toEqual([200, undefined]);
        expect(found.largest).toEqual(typeof largest === "string" ? largest : expect.stringMatching(largest));
      });
    }

    it("has one React when it comes from two places", async () => {
      const { code } = await build(`q=react-dom@19.2.0/client,esm.sh:react@19.2.0&engine=${engine}`);
      expect([...new Set(code.match(/\b19\.\d+\.\d+\b/g))]).toEqual(["19.2.0"]);
    });

    it("refuses another version than the request, which Skypack sends without an error", async () => {
      const { status, body } = await build(`q=skypack:react@19&engine=${engine}`);
      expect([status, body.messages?.join()]).toEqual([422, expect.stringContaining("Skypack sent react@")]);
    });
  });
}

describe("live, with another version of esbuild", () => {
  for (const [range, version] of [["0.20", "0.20.2"], ["0.21.5", "0.21.5"], ["0.25", "0.25.12"]] as const) {
    it(`${range} builds with ${version}`, async () => {
      const found = await build(`q=react@19.2.0,react-dom@19.2.0/client&engine=esbuild@${range}`);
      expect([found.status, found.body.engine]).toEqual([200, { name: "esbuild", version }]);
      expect(found.largest).toBe("react-dom@19.2.0");
    });
  }

  it("refuses a version that does not exist", async () => {
    expect((await build("q=clsx@2.1.1&engine=esbuild@99")).status).toBe(404);
  });
});
