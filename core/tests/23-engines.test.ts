/**
 * Scenario 23: every engine keeps the same contract.
 *
 * The same tests run on esbuild and on rolldown, with plugins that hold their
 * modules in memory. The last group checks the bundlejs plugins with packages
 * from npm.
 */
import { afterAll, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import * as rolldown from "rolldown";

import type { ESBUILD } from "../types.ts";
import type { BuildInputType, Plugin } from "../engine/engine.ts";
import { build } from "../build.ts";
import { Rolldown } from "../engine/rolldown/rolldown.ts";
import { setFile, useFileSystem } from "../utils/filesystem.ts";
import { Esbuild } from "../engine/esbuild.ts";

const esbuild = new Esbuild();
const ENGINES = [esbuild, new Rolldown(rolldown)];

/** Serve modules from memory under the namespace `memory`, and list the ones that were loaded. */
function memory(files: Record<string, string | ESBUILD.OnLoadResult>, sideEffects = true) {
  const loaded: string[] = [];
  const plugin: Plugin = {
    name: "memory",
    setup(build) {
      build.onResolve({ filter: /^\// }, ({ path }) => path in files ? { path, namespace: "memory", sideEffects } : undefined);
      build.onLoad({ filter: /.*/, namespace: "memory" }, ({ path }) => {
        loaded.push(path);
        const file = files[path];
        return typeof file === "string" ? { contents: file, loader: "ts" } : file;
      });
    },
  };
  return { plugin, loaded };
}

/** Options that each test starts from. */
const input = (plugins: Plugin[], options: Partial<BuildInputType> = {}): BuildInputType => ({
  entryPoints: ["/index.ts"], bundle: true, format: "esm", platform: "browser", outdir: "/", logLevel: "silent", plugins, ...options,
});

/** Run a bundle and return what it exports. */
const run = (output: ESBUILD.OutputFile) => import(`data:text/javascript,${encodeURIComponent(output.text)}`);
const script = (files: ESBUILD.OutputFile[]) => files.find(({ path }) => path.endsWith(".js"))!;

afterAll(() => esbuild[Symbol.asyncDispose]());

for (const engine of ENGINES) {
  describe(`23 · ${engine.name}`, () => {
    it("bundles modules from plugins", async () => {
      const { plugin } = memory({ "/index.ts": `import { two } from "/two.ts"; export const four: number = two * 2;`, "/two.ts": "export const two = 2;" });
      const { outputFiles, errors } = await engine.build(input([plugin], { minify: true }));
      expect(errors).toEqual([]);
      expect(script(outputFiles).path).toBe("/index.js");
      expect((await run(script(outputFiles))).four).toBe(4);
    });

    it("uses the first plugin that returns a result", async () => {
      const { plugin: second } = memory({ "/index.ts": "export const from = 'second';" });
      const { plugin: first } = memory({ "/index.ts": "export const from = 'first';" });
      const silent: Plugin = { name: "silent", setup: (build) => build.onResolve({ filter: /.*/ }, () => undefined) };
      const { outputFiles } = await engine.build(input([silent, first, second]));
      expect((await run(script(outputFiles))).from).toBe("first");
    });

    it("passes plugin data, namespace and folder of the importer to its imports", async () => {
      const seen: unknown[] = [];
      const plugin: Plugin = {
        name: "trace",
        setup(build) {
          build.onResolve({ filter: /.*/ }, ({ path, importer, namespace, resolveDir, pluginData, kind }) => {
            if (path === "./child") seen.push({ importer, namespace, resolveDir, pluginData, kind });
            return { path, namespace: "trace", pluginData: { from: "resolve" } };
          });
          build.onLoad({ filter: /.*/, namespace: "trace" }, ({ path, pluginData }) => ({
            contents: path === "/index.ts" ? `export * from "./child";` : "export const child = 1;",
            resolveDir: "/folder",
            pluginData: { ...pluginData, then: "load" },
          }));
        },
      };
      await engine.build(input([plugin]));
      expect(seen).toEqual([{ importer: "/index.ts", namespace: "trace", resolveDir: "/folder", pluginData: { from: "resolve", then: "load" }, kind: "import-statement" }]);
    });

    it("lets a plugin ask the chain again", async () => {
      const alias: Plugin = {
        name: "alias",
        setup: (build) => build.onResolve({ filter: /^alias$/ }, (args) => build.resolve("/real.ts", { kind: args.kind, resolveDir: "/" })),
      };
      const { plugin } = memory({ "/index.ts": `export { real } from "alias";`, "/real.ts": "export const real = true;" });
      const { outputFiles } = await engine.build(input([alias, plugin]));
      expect((await run(script(outputFiles))).real).toBe(true);
    });

    it("rejects with the message of the plugin", async () => {
      const plugin: Plugin = { name: "broken", setup: (build) => build.onResolve({ filter: /.*/ }, () => ({ errors: [{ text: "no such package" }] })) };
      await expect(engine.build(input([plugin]))).rejects.toMatchObject({ errors: [expect.objectContaining({ text: "no such package" })] });
    });

    it("rejects when nothing resolves an import", async () => {
      const { plugin } = memory({ "/index.ts": `import "missing";` });
      await expect(engine.build(input([plugin]))).rejects.toMatchObject({ errors: [expect.objectContaining({ text: expect.stringContaining(`Could not resolve "missing"`) })] });
    });

    it("shows the position of a syntax error", async () => {
      const { plugin } = memory({ "/index.ts": "export const = 1;" });
      const failure: ESBUILD.BuildFailure = await engine.build(input([plugin])).then(() => { throw new Error("The build passed"); }, (error) => error);
      expect(failure.errors[0].location).toMatchObject({ line: 1, column: 13 });
      expect((await engine.format(failure.errors, { kind: "error" })).join()).toContain("/index.ts:1:13");
    });

    it("keeps the bytes of a binary file", async () => {
      const bytes = Uint8Array.of(0, 0xff, 0x80, 0xc3);
      const { plugin } = memory({
        "/index.ts": `export { default as png } from "/a.png"; export { default as wasm } from "/b.wasm";`,
        "/a.png": { contents: bytes, loader: "dataurl" },
        "/b.wasm": { contents: bytes, loader: "file" },
      });
      const { outputFiles } = await engine.build(input([plugin]));
      const { png, wasm } = await run(script(outputFiles));
      expect(png).toBe("data:image/png;base64,AP+Aww==");
      expect(outputFiles.find(({ path }) => path === wasm.replace("./", "/"))?.contents).toEqual(bytes);
    });

    it("describes the bundle in a metafile", async () => {
      const { plugin } = memory({
        "/index.ts": `import { long } from "/long.ts"; export const text = long; export { ext } from "outside";`,
        "/long.ts": `export const long = "${"x".repeat(500)}"; export const unused = "${"y".repeat(500)}";`,
      });
      for (const minify of [false, true]) {
        const { metafile, outputFiles } = await engine.build(input([plugin], { metafile: true, minify, external: ["outside"] }));
        const output = Object.values(metafile!.outputs)[0]!;
        expect(output.bytes).toBe(script(outputFiles).contents.length);
        expect(output.exports.toSorted()).toEqual(["ext", "text"]);
        expect(output.imports).toEqual([{ path: "outside", kind: "import-statement", external: true }]);

        const long = output.inputs["memory:/long.ts"]!.bytesInOutput;
        expect(long).toBeGreaterThan(450);
        expect(long).toBeLessThanOrEqual(output.bytes);
        expect(metafile!.inputs["memory:/index.ts"]!.imports.map(({ path }) => path)).toEqual(["memory:/long.ts", "outside"]);
        expect(await engine.analyze(metafile!)).toMatch(/index\.js .*100\.0%[^]*memory:\/long\.ts/u);
      }
    });

    it("leaves out the default export of a package that has none", async () => {
      const { plugin } = memory({
        "/index.ts": `export * from "/a.ts";\nexport { default } from "/a.ts";\nexport { default as second } from "/b.ts";\nexport { default as third } from "/c.ts";`,
        "/a.ts": "export const a = 1;",
        "/b.ts": "export default 2;",
        "/c.ts": { contents: "module.exports = 3;", loader: "js" },
      });
      const { outputFiles } = await engine.build(input([plugin]));
      expect({ ...await run(script(outputFiles)) }).toEqual({ a: 1, second: 2, third: 3 });
    });

    for (const format of ["esm", "cjs"] as const) {
      it(`reports an export that does not exist, as ${format}`, async () => {
        const { plugin } = memory({ "/index.ts": { contents: `export { nope } from "/a.ts";`, loader: "js" }, "/a.ts": "export const a = 1;" });
        await expect(engine.build(input([plugin], { format }))).rejects.toMatchObject({ errors: [expect.objectContaining({ text: expect.stringContaining("nope") })] });
      });
    }

    it("runs builds at the same time without mixing them", async () => {
      const names = Array.from({ length: 10 }, (_, i) => `build${i}`);
      const outputs = await Promise.all(names.map((name) => engine.build(input([memory({ "/index.ts": `export const name = "${name}";` }).plugin]))));
      expect(await Promise.all(outputs.map(async ({ outputFiles }) => (await run(script(outputFiles))).name))).toEqual(names);
    });
  });
}

describe("23 · rolldown only", () => {
  const [, engine] = ENGINES;

  it("does not load re-exported modules that nothing uses", async () => {
    const files = { "/index.ts": `export { a } from "/all.ts";`, "/all.ts": `export { a } from "/a.ts"; export { b } from "/b.ts";`, "/a.ts": "export const a = 1;", "/b.ts": "export const b = 1;" };
    const { plugin, loaded } = memory(files, false);
    await engine.build(input([plugin]));
    expect(loaded.sort()).toEqual(["/a.ts", "/all.ts", "/index.ts"]);
  });

  it("names an option that it does not support", async () => {
    await expect(engine.build(input([], { mangleProps: /_$/ }))).rejects.toThrow("rolldown does not support these options: mangleProps");
  });

  it("says that it cannot bundle CSS", async () => {
    const { plugin } = memory({ "/index.ts": `import "/a.css";`, "/a.css": { contents: "a {}", loader: "css" } });
    await expect(engine.build(input([plugin]))).rejects.toMatchObject({ errors: [{ text: expect.stringContaining("cannot bundle CSS") }] });
  });
});

describe("23 · npm packages on both engines", () => {
  const sources = {
    "an ESM package": `export * from "spring-easing@2.3.3";`,
    "a CommonJS package": `import * as react from "react@19.2.0"; export const { createElement, useState } = react;`,
    "one export of a barrel": `export { debounce } from "lodash-es@4.17.21";`,
    "JavaScript that is not valid TypeScript": `export { Vector3 } from "three@0.180.0";`,
  };

  for (const [name, source] of Object.entries(sources)) {
    it(`${name} has the same exports`, async () => {
      const exports = await Promise.all(ENGINES.map(async (engine) => {
        const files = await useFileSystem();
        await setFile(files, "/index.ts", source);
        await using result = await build({ entryPoints: ["/index.ts"], cdn: "npm.registry" }, { engine, files });
        return Object.keys(await run(script(result.contents))).sort();
      }));
      expect(exports[0].length).toBeGreaterThan(0);
      expect(exports[1]).toEqual(exports[0]);
    });
  }
});
