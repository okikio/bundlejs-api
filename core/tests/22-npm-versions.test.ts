import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";

import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { resolveVersion } from "@bundle/utils/npm-search";
import { build, setFile, useFileSystem } from "../mod.ts";
import { Esbuild } from "../engine/esbuild/esbuild.ts";
import { shared } from "../utils/installed.ts";

describe("shared", () => {
  const installed = { react: "19.2.0" };
  // The same answers as `npm install react@19.2.0 <package>` with npm 10.9.9
  const cases = [
    ["^19.2.0", "19.2.0", "a range that accepts the installed version"],
    ["*", "19.2.0", "any version"],
    ["latest", "19.2.0", "no range"],
    ["^18.0.0", "^18.0.0", "a range that needs another version"],
    ["next", "next", "a tag"],
  ] as const;
  for (const [range, version, name] of cases) {
    it(`${name}: ${range} → ${version}`, () => expect(shared(installed, "react", range)).toBe(version));
  }
  it("leaves other packages alone", () => expect(shared(installed, "constructor", "^1")).toBe("^1"));
});

describe("resolveVersion", () => {
  const cache = new FetchCache({
    fetch: () => Promise.resolve(Response.json({ versions: { "1.0.0": {}, "1.1.0": {}, "1.2.0": {} }, "dist-tags": { latest: "1.1.0" } })),
  });
  it("prefers latest when the range accepts it", async () => {
    expect(await resolveVersion("x@^1.0.0", undefined, { cache })).toBe("1.1.0");
  });
  it("takes the newest version when latest does not fit", async () => {
    expect(await resolveVersion("x@^1.2.0", undefined, { cache })).toBe("1.2.0");
  });
});

/** Build `source` with real packages. */
async function bundle(source: string, config: Parameters<typeof build>[0]) {
  await using engine = new Esbuild();
  const files = await useFileSystem();
  await setFile(files, "/index.ts", source);
  await using result = await build({ entryPoints: ["/index.ts"], ...config }, { engine, files, cache: new FetchCache() });
  return result.contents[0]!.text;
}

describe("build", () => {
  const source = `export * from "react@19.2.0"; export { createRoot } from "react-dom@19.2.0/client";`;

  it("shares one React between the request and react-dom", async () => {
    const code = await bundle(source, { installed: { react: "19.2.0", "react-dom": "19.2.0" } });
    expect([...new Set(code.match(/\b19\.\d+\.\d+\b/g))]).toEqual(["19.2.0"]);
  });

  it("keeps production mode when the caller has an own define", async () => {
    const code = await bundle(`console.log(process.env.NODE_ENV, OWN);`, { esbuild: { define: { OWN: "1" } } });
    expect(code).toContain(`"production"`);
    expect(code).not.toContain("process.env");
  });
});
