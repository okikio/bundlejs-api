/**
 * Scenario 25: a build chooses the version of its engine.
 *
 * The engines here only record what happens to them. `services/builds/tests/live.test.ts` runs real old versions.
 */
import { describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { TarStream } from "@bundle/utils/tar";
import type { Engine } from "../engine/engine.ts";
import { createEngines, type EngineSource } from "../engine/engines.ts";
import { esbuildVersions } from "../engine/esbuild/versions.ts";

/** An engine that writes what happens to it in `log`. */
function fake(name: string, version: string, log: string[] = []): Engine {
  const none = () => Promise.reject(new Error("not in this test"));
  return { name, version, build: none, format: none, analyze: none, [Symbol.asyncDispose]: () => (log.push(`close ${version}`), Promise.resolve()) };
}

function source(log: string[], open = (version: string) => Promise.resolve(fake("esbuild", version, log))): EngineSource {
  return {
    name: "esbuild",
    find: (range) => Promise.resolve(range.startsWith("0.") ? range : undefined),
    open: (version) => (log.push(`open ${version}`), open(version)),
  };
}
const id = (version: string) => ({ name: "esbuild", version });
const idle = () => Promise.resolve();

describe("25 · Choose an engine", () => {
  const ready = [fake("esbuild", "0.28.1"), fake("esbuild", "0.25.4"), fake("esbuild", "0.25.9"), fake("rolldown", "1.5.1")];

  for (const [request, version] of [
    ["esbuild", "0.28.1"],
    ["rolldown", "1.5.1"],
    ["esbuild@0.25.4", "0.25.4"],
    ["esbuild@0.25", "0.25.9"],
    // The default wins when the range accepts it
    ["esbuild@>=0.25", "0.28.1"],
    ["esbuild@0.21.5", undefined],
    ["webpack", undefined],
  ] as const) {
    it(`${request} is ${version ?? "refused"}`, async () => {
      expect((await createEngines(ready).find(request))?.version).toBe(version);
    });
  }

  it("asks the source only for a version that is not ready", async () => {
    const log: string[] = [];
    const engines = createEngines(ready, { sources: [source(log)] });
    expect(await engines.find("esbuild@0.21.5")).toEqual(id("0.21.5"));
    expect(engines.list).toEqual([
      { name: "esbuild", version: "0.28.1", versions: ["0.28.1", "0.25.4", "0.25.9"], more: true },
      { name: "rolldown", version: "1.5.1", versions: ["1.5.1"], more: false },
    ]);
    expect(log).toEqual([]);
  });
});

describe("25 · Open and close engines", () => {
  it("opens a version once for builds at the same time", async () => {
    const log: string[] = [];
    const engines = createEngines([], { sources: [source(log)] });
    await Promise.all([1, 2, 3].map(() => engines.use(id("0.21.0"), idle)));
    expect(log).toEqual(["open 0.21.0"]);
  });

  it("closes the version that waits longest, and keeps the others", async () => {
    const log: string[] = [];
    const engines = createEngines([], { sources: [source(log)], limit: 2 });
    for (const version of ["0.21.0", "0.22.0", "0.21.0", "0.23.0"]) await engines.use(id(version), idle);
    expect(log).toEqual(["open 0.21.0", "open 0.22.0", "open 0.23.0", "close 0.22.0"]);
  });

  it("never closes a version that a build uses", async () => {
    const log: string[] = [];
    const engines = createEngines([], { sources: [source(log)], limit: 1 });
    const slow = Promise.withResolvers<void>();
    const build = engines.use(id("0.21.0"), () => slow.promise);
    await engines.use(id("0.22.0"), idle);
    expect(log).not.toContain("close 0.21.0");
    slow.resolve();
    await build;
  });

  it("tries again after an engine that did not open", async () => {
    const log: string[] = [];
    let attempts = 0;
    const engines = createEngines([], {
      sources: [source(log, (version) => ++attempts === 1 ? Promise.reject(new Error("offline")) : Promise.resolve(fake("esbuild", version)))],
    });
    await expect(engines.use(id("0.21.0"), idle)).rejects.toThrow("offline");
    await engines.use(id("0.21.0"), idle);
    expect(attempts).toBe(2);
  });

  it("closes only what it opened", async () => {
    const log: string[] = [];
    const engines = createEngines([fake("esbuild", "0.28.1", log)], { sources: [source(log)] });
    await engines.use(id("0.28.1"), idle);
    await engines.use(id("0.21.0"), idle);
    await engines[Symbol.asyncDispose]();
    expect(log).toEqual(["open 0.21.0", "close 0.21.0"]);
  });
});

describe("25 · Download esbuild", () => {
  /** A registry with one version, whose archive has code that must not run. */
  async function registry(integrity: string) {
    const code = new TextEncoder().encode("globalThis.ran = true;");
    const files = ["package/esm/browser.min.js", "package/esbuild.wasm"].map((path) => ({ type: "file" as const, path, size: code.length, readable: new Response(code).body! }));
    const tarball = await new Response(ReadableStream.from(files).pipeThrough(new TarStream()).pipeThrough(new CompressionStream("gzip"))).bytes();
    const release = { dist: { tarball: "https://registry.npmjs.org/esbuild-wasm/-/a.tgz", integrity } };
    return new FetchCache({
      fetch: (input) => {
        const url = String(input);
        if (url.endsWith(".tgz")) return Promise.resolve(new Response(tarball));
        return Promise.resolve(Response.json(/\d$/u.test(url) ? release : { versions: { "0.19.12": release, "0.21.5": release }, "dist-tags": { latest: "0.21.5" } }));
      },
    });
  }

  it("does not run code with another hash than the registry gives", async () => {
    const source = esbuildVersions(await registry("sha512-AAAA"));
    await expect(source.open("0.21.5")).rejects.toThrow("does not have the hash");
    expect("ran" in globalThis).toBe(false);
  });

  it("finds a range, and refuses versions that cannot stop", async () => {
    const source = esbuildVersions(await registry(""));
    expect(await source.find("0.21")).toBe("0.21.5");
    expect(await source.find("0.19")).toBe(undefined);
    expect(await source.find("not a range")).toBe(undefined);
  });
});
