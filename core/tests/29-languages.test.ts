/** Which compiler each file gets, and what the build does with the result. The live suite runs the real compilers. */
import { describe, it, afterAll } from "@std/testing/bdd";
import { expect } from "@std/expect";
import type { CompileInputType, FileType, ProjectType } from "../languages/language.ts";
import type { Compilers } from "../languages/compilers.ts";
import { astro } from "../languages/astro.ts";
import { reactCompiler, vueJsx } from "../languages/jsx.ts";
import { solid } from "../languages/solid.ts";
import { svelte } from "../languages/svelte.ts";
import { inWorker } from "../languages/worker.ts";
import { build, setFile, useFileSystem } from "../mod.ts";
import { offline, openEngines, run } from "./run.ts";

const file = (path: string, code = ""): FileType => ({ path, code, loader: "tsx" });
const project = (versions: Record<string, string> = {}, more: Partial<ProjectType> = {}): ProjectType => ({ server: false, version: (name) => versions[name] ?? "latest", ...more });

describe("the choice of a compiler", () => {
  const moduleOf = (path: string, code: string, given = project()) => solid.match(file(path, code), given)?.options.moduleName;

  it("Solid 1 and 2 have other modules, and the version in the file stays", () => {
    expect(moduleOf("/a.tsx", `import { render } from "solid-js@1/web";`)).toBe("solid-js@1/web");
    expect(moduleOf("/a.tsx", `import { render } from "@solidjs/web@2.0.1";`)).toBe("@solidjs/web@2.0.1");
  });
  it("a component that only imports `solid-js` uses the version of the project", () => {
    const code = `import { createSignal } from "solid-js";`;
    expect(moduleOf("/a.tsx", code)).toBe("@solidjs/web");
    expect(moduleOf("/a.tsx", code, project({ "solid-js": "1.9.21" }))).toBe("solid-js/web");
  });
  it("`jsxImportSource` chooses Solid, as an option and in the file", () => {
    expect(moduleOf("/a.tsx", "<a />", project({}, { jsxImportSource: "@solidjs/web" }))).toBe("@solidjs/web");
    expect(moduleOf("/a.tsx", "/** @jsxImportSource solid-js@1 */ <a />")).toBe("solid-js@1/web");
  });
  it("React and the files of Solid itself get no compiler", () => {
    expect(moduleOf("/a.tsx", `import { useState } from "react";`)).toBeUndefined();
    expect(moduleOf("/server.js", `import { createSignal } from "solid-js"; "<a />"`)).toBeUndefined();
  });
  it("Svelte renders text on a server, and reads modules", () => {
    expect(svelte.match(file("/A.svelte"), project({}, { server: true }))?.options).toEqual({ isModule: false, isTypeScript: false, generate: "server" });
    expect(svelte.match(file("/a.svelte.ts"), project())?.options).toEqual({ isModule: true, isTypeScript: true, generate: "client" });
  });
  it("React Compiler only runs when the project asks for it, and fits the version of React", () => {
    const code = `import { useState } from "react@18";`;
    expect(reactCompiler.match(file("/a.tsx", code), project())).toBeUndefined();
    expect(reactCompiler.match(file("/a.tsx", code), project({}, { reactCompiler: true }))?.options.target).toBe("18");
    expect(reactCompiler.match(file("/a.tsx"), project({ react: "19.3.1" }, { reactCompiler: true }))?.options.target).toBe("19");
  });
  it("Vue has JSX of its own", () => {
    expect(vueJsx.match(file("/a.tsx", `import { ref } from "vue";`), project())?.program).toContain("@vue/babel-plugin-jsx");
    expect(vueJsx.match(file("/a.ts", `import { ref } from "vue";`), project())).toBeUndefined();
  });
  it("Astro changed its compiler in version 7", () => {
    expect(astro.match(file("/A.astro"), project({ astro: "5.18.0" }))?.program).toContain("@astrojs/compiler@4");
    expect(astro.match(file("/A.astro"), project())?.program).toContain("compiler-binding-wasm32-wasi");
  });
});

describe("a build with a compiler", () => {
  const { engines, close } = openEngines();
  afterAll(close);

  for (const engine of engines) {
    async function bundle(sources: Record<string, string>, compile: (input: CompileInputType) => Awaited<ReturnType<Compilers["compile"]>>) {
      const files = await useFileSystem();
      for (const [path, text] of Object.entries(sources)) await setFile(files, path, text);
      const compilers: Compilers = { compile: (_program, input) => Promise.resolve().then(() => compile(input)) };
      await using built = await build({ entryPoints: ["/index.tsx"], esbuild: { logLevel: "silent" } }, { engine, files, cache: offline, compilers });
      const read = (extension: string) => built.contents.find(({ path }) => path.endsWith(extension))?.text ?? "";
      return { js: read(".js"), css: read(".css").trim(), warnings: built.warnings.map(({ text }) => text) };
    }

    describe(engine.name, () => {
      it("puts the CSS of a component in the CSS of the build", async () => {
        const { js, css, warnings } = await bundle(
          { "/index.tsx": `export { default } from "./A.svelte";`, "/A.svelte": "<b />", "/photo.png": "x" },
          ({ code }) => ({ code: `export default ${JSON.stringify(code)};`, css: "b { background: url(./photo.png); }", warnings: ["careful"] }),
        );
        expect((await run(js)).default).toBe("<b />");
        expect(css).toMatch(/^b\{background:url\(["']?data:/u);
        expect(warnings).toContain("careful");
      });

      it("gives Sass the files that a style imports", async () => {
        let given: CompileInputType | undefined;
        await bundle(
          { "/index.tsx": `import "./a.scss";`, "/a.scss": `@use "ui/colors"; @import "none";`, "/ui/_colors.scss": `@use "../base" as *; a { b: url("i.png") }`, "/_base.scss": "$a: red;", "/ui/i.png": "x" },
          (input) => (given = input, { code: "a { b: c }" }),
        );
        // `colors` names the variables, so the full path must keep that name
        expect(given!.code).toBe(`@use "/ui/_colors.scss" as colors; @import "none";`);
        expect(given!.files).toEqual({ "/ui/_colors.scss": `@use "/_base.scss" as *; a { b: url("bundlejs:url/0/i.png") }`, "/_base.scss": "$a: red;" });
      });

      it("finds an image beside the style that names it", async () => {
        const { css } = await bundle(
          { "/index.tsx": `import "./a.scss";`, "/a.scss": `@use "ui/colors";`, "/ui/_colors.scss": `a { b: url("i.png") }`, "/ui/i.png": "x" },
          ({ files }) => ({ code: files!["/ui/_colors.scss"]! }),
        );
        expect(css).toContain("data:image/png");
      });

      it("names the file of an error", async () => {
        const failed = await bundle({ "/index.tsx": `import "./A.vue";`, "/A.vue": "<" }, () => { throw new Error("no end tag"); }).catch((error) => error);
        expect(failed.messages.join()).toContain("/A.vue: no end tag");
      });
    });
  }
});

describe("a compiler in a worker", () => {
  const input: CompileInputType = { path: "/a", code: "a", options: {} };

  it("returns the result, and the text of an error", async () => {
    const { compile } = await inWorker().start(`export default ({ code }) => { if (code === "bad") throw new Error("it is bad"); return { code: code + "!" }; };`);
    expect((await compile(input)).code).toBe("a!");
    await expect(compile({ ...input, code: "bad" })).rejects.toThrow("it is bad");
  });
  it("stops an endless loop, and then works again", async () => {
    const { compile } = await inWorker({ limit: 300 }).start(`export default ({ code }) => { while (code === "loop"); return { code }; };`);
    await expect(compile({ ...input, code: "loop" })).rejects.toThrow("300 ms");
    expect((await compile(input)).code).toBe("a");
  });
  it("has no permissions in Deno", async () => {
    const { compile } = await inWorker().start(`export default () => ({ code: Deno.readTextFileSync("/etc/hostname") });`);
    await expect(compile(input)).rejects.toThrow(/read access|allow-read/u);
  });
});
