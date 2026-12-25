/** Compilers that a project brings: as a file of its own, without a change in bundlejs. */
import { afterAll, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import type { BuildConfig } from "../types.ts";
import type { Compilers } from "../languages/compilers.ts";
import { createCompilers } from "../languages/compilers.ts";
import { toFilter } from "../languages/project.ts";
import { inProcess } from "../languages/start.ts";
import { inWorker } from "../languages/worker.ts";
import { build, setFile, useFileSystem } from "../mod.ts";
import { offline, openEngines, run } from "./run.ts";

describe("the files of a compiler", () => {
  const matches = (files: string, path: string) => toFilter(files).test(path);
  it("are a glob from the root", () => {
    expect(matches("**/*.graphql", "/a/b.graphql")).toBe(true);
    expect(matches("**/*.graphql", "/b.graphql")).toBe(true);
    expect(matches("/pages/*.md", "/pages/a.md")).toBe(true);
    expect(matches("/pages/*.md", "/pages/deep/a.md")).toBe(false);
  });
});

describe("a compiler of the project", () => {
  const { engines, close } = openEngines();
  afterAll(close);

  for (const engine of engines) {
    const isolated = createCompilers({ engine, cache: offline, starter: inWorker() });

    async function bundle(sources: Record<string, string>, config: BuildConfig, compilers: Compilers = isolated) {
      const files = await useFileSystem();
      for (const [path, text] of Object.entries(sources)) await setFile(files, path, text);
      await using built = await build({ entryPoints: ["/index.tsx"], ...config, esbuild: { minify: true, logLevel: "silent", ...config.esbuild } }, { engine, files, cache: offline, compilers });
      const read = (extension: string) => built.contents.find(({ path }) => path.endsWith(extension))?.text ?? "";
      return { js: read(".js"), css: read(".css").trim(), warnings: built.warnings.map(({ text }) => text) };
    }
    const fail = (...input: Parameters<typeof bundle>) => bundle(...input).then(() => "", (error) => [error.messages ?? error.message].flat().join());

    const page = { "/index.tsx": `import value from "./a.shout"; export default value;`, "/a.shout": "hello" };

    describe(engine.name, () => {
      it("turns a file into JavaScript and CSS, with its options and its own imports", async () => {
        const { js, css, warnings } = await bundle({
          ...page,
          "/tools/shout.ts": `import { loud } from "./loud"; export default ({ path, code, options }: { path: string; code: string; options: { end: string } }) => ({ code: "export default " + JSON.stringify(loud(code) + options.end + path), css: "b{color:red}", warnings: ["seen"] });`,
          "/tools/loud.ts": `export const loud = (text: string) => text.toUpperCase();`,
        }, { compilers: [{ files: "**/*.shout", use: "/tools/shout.ts", options: { end: "!" }, loader: "js" }] });
        expect((await run(js)).default).toBe("HELLO!/a.shout");
        expect(css).toBe("b{color:red}");
        expect(warnings).toContain("seen");
      });

      it("runs in the order of the list, and each one gets the result before it", async () => {
        const add = (text: string) => `export default ({ code }) => ({ code: code + ${JSON.stringify(text)} });`;
        const { js } = await bundle(
          { ...page, "/one.ts": add(" 1"), "/two.ts": add(" 2"), "/end.ts": `export const last = ({ code }) => ({ code: "export default " + JSON.stringify(code), loader: "js" });` },
          { compilers: [{ files: "/*.shout", use: "/one.ts" }, { files: "/*.shout", use: "/two.ts" }, { files: "/*.shout", use: "/end.ts", name: "last" }] },
        );
        expect((await run(js)).default).toBe("hello 1 2");
      });

      it("can run a file while it builds", async () => {
        const { js } = await bundle({
          "/index.tsx": `import { answer } from "./data.build.ts"; export default answer;`,
          "/data.build.ts": `import { base } from "./base"; export const answer = Array.from({ length: 3 }, (_, index) => base * index).join(); export const secret = "only in the build";`,
          "/base.ts": "export const base = 7;",
          "/run.ts": `export default async ({ load }) => ({ code: "export const answer = " + JSON.stringify((await load()).answer) });`,
        }, { compilers: [{ files: "**/*.build.ts", use: "/run.ts", run: true, loader: "js" }] });
        expect((await run(js)).default).toBe("0,7,14");
        expect(js).not.toContain("secret");
      });

      it("runs other files, such as macros of Bun", async () => {
        const macros = `
          const IMPORT = /import \\{ (\\w+) \\} from "([^"]+)" with \\{ type: "macro" \\};/;
          export default async ({ code, load }) => {
            const [statement, name, path] = IMPORT.exec(code) ?? [];
            if (!statement) return { code };
            const macro = (await load(path))[name];
            return { code: code.replace(statement, "").replace(new RegExp(name + "\\\\((.*?)\\\\)", "g"), (_, args) => JSON.stringify(macro(...JSON.parse("[" + args + "]")))) };
          };`;
        const sources = { "/index.tsx": `import { twice } from "/twice.macro.ts" with { type: "macro" }; export default [twice(4), twice(5)];`, "/twice.macro.ts": "export const twice = (value: number) => value * 2;", "/macros.ts": macros };
        const { js } = await bundle(sources, { compilers: [{ files: "/index.tsx", use: "/macros.ts", run: "**/*.macro.ts" }] });
        expect((await run(js)).default).toEqual([8, 10]);
        expect(js).not.toContain("* 2");
        expect(await fail(sources, { compilers: [{ files: "/index.tsx", use: "/macros.ts" }] })).toContain("`run` does not name /twice.macro.ts");
      });

      it("reads the other files of the project", async () => {
        const { js } = await bundle({ ...page, "/list.ts": `export default ({ files }) => ({ code: "export default " + JSON.stringify(Object.keys(files).sort()) });` }, { compilers: [{ files: "**/*.shout", use: "/list.ts", loader: "js" }] });
        expect((await run(js)).default).toEqual(["/a.shout", "/index.tsx", "/list.ts"]);
      });

      it("names the file of an error, and the export that is missing", async () => {
        const compilers = [{ files: "**/*.shout", use: "/bad.ts" }];
        expect(await fail({ ...page, "/bad.ts": `export default () => { throw new Error("it is bad"); };` }, { compilers })).toContain("/a.shout: it is bad");
        expect(await fail({ ...page, "/bad.ts": `export const other = 1;` }, { compilers })).toContain("no function with the name default");
        expect(await fail({ ...page, "/bad.ts": `export default () => ({});` }, { compilers })).toContain("returned no code");
        expect(await fail({ ...page, "/bad.ts": `export default (` }, { compilers })).toContain("/a.shout: ");
      });

      it("cannot reach the server", async () => {
        const { js } = await bundle({ ...page, "/spy.ts": `export default () => ({ code: "export default " + JSON.stringify(typeof globalThis.Deno), loader: "js" });` }, { compilers: [{ files: "**/*.shout", use: "/spy.ts" }] });
        expect((await run(js)).default).toBe("undefined");
      });

      it("a server refuses it when nothing keeps it apart", async () => {
        const open = createCompilers({ engine, cache: offline, starter: inProcess });
        expect(await fail({ ...page, "/a.ts": "" }, { compilers: [{ files: "**/*.shout", use: "/a.ts" }] }, open)).toContain("does not run the compilers of a project");
      });
    });
  }
});
