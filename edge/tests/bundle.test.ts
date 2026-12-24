import { afterAll, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { Esbuild } from "@bundle/core";

import { bundle } from "../bundle.ts";

const engine = new Esbuild();

/** Bundle source code that needs no packages, and return the output. */
async function output(source: string, entry: string): Promise<string> {
  const url = new URL("https://edge.test/");
  const [response, text] = await bundle(url, source, { entryPoints: [entry], compression: "gzip" }, [], [], "", engine);
  expect(response.status).toBe(200);
  return text;
}

describe("bundle", () => {
  afterAll(() => engine[Symbol.asyncDispose]());

  it("keeps the files of requests that run at the same time apart", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `request${i}`);
    const outputs = await Promise.all(names.map((name) => output(`export const owner = "${name}";`, "/index.ts")));

    // Every request uses the same entry path, so a shared file would show another owner.
    expect(outputs.map((text) => /request\d+/.exec(text)?.[0])).toEqual(names);
  });

  it("does not keep files from an earlier request", async () => {
    await output("export const secret = 1;", "/secret.ts");
    await expect(output(`export * from "./secret.ts";`, "/index.ts")).rejects.toMatchObject({ msgs: expect.arrayContaining([expect.stringContaining("Could not resolve")]) });
  });
});
