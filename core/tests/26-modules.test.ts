/**
 * Scenario 26: an import says which type a file has.
 *
 * This is what TypeScript 7.1 can describe: import attributes and source phase imports. The queries come from Vite.
 */
import { afterAll, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { readWasm } from "../utils/wasm.ts";
import { rewriteImports } from "../utils/syntax.ts";
import { bundle, type FilesType, openEngines, run } from "./run.ts";

/** `(func (export "add") (param i32 i32) (result i32))` */
const add = Uint8Array.fromBase64("AGFzbQEAAAABBwFgAn9/AX8DAgEABwcBA2FkZAAACgkBBwAgACABags=");
/** Imports `twice` from `./env.js`, and exports `run`, which calls it with 21. */
const imports = Uint8Array.fromBase64("AGFzbQEAAAABCgJgAX8Bf2AAAX8CEgEILi9lbnYuanMFdHdpY2UAAAMCAQEHBwEDcnVuAAEKCAEGAEEVEAAL");

const { engines, close } = openEngines();
afterAll(close);

for (const engine of engines) {
  describe(`26 · Types of imports, with ${engine.name}`, () => {
    const value = async (source: string, files: FilesType = {}, format?: "cjs" | "iife") =>
      (await run((await bundle(engine, { "/index.tsx": source, ...files }, { esbuild: { format } })).js)).default;

    for (const [type, expected] of [["text", "x: 1"], ["yaml", { x: 1 }]] as const) {
      it(`type: ${type}, for any extension`, async () => {
        expect(await value(`import a from "./a.ts" with { type: "${type}" }; export default a;`, { "/a.ts": "x: 1" })).toEqual(expected);
      });
    }

    it("type: bytes keeps each byte", async () => {
      const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
      expect(await value(`import a from "./a.png" with { type: "bytes" }; export default a;`, { "/a.png": bytes })).toEqual(bytes);
    });

    it("type: css is a style sheet, and not a file", async () => {
      const { js, css } = await bundle(engine, {
        "/index.tsx": `import a from "./a.css" with { type: "css" }; export default a;`,
        "/a.css": `@import "./b.css"; a { color: red }`,
        "/b.css": "b { color: blue }",
      });
      expect(css).toBe("");
      const sheets = globalThis as { CSSStyleSheet?: unknown };
      sheets.CSSStyleSheet = class { text = ""; replaceSync(text: string) { this.text = text; } };
      try {
        expect((await run(js)).default.text.trim()).toBe("b{color:#00f}a{color:red}");
      } finally {
        delete sheets.CSSStyleSheet;
      }
    });

    it("one file can have two types", async () => {
      expect(await value(`import a from "./a.json" with { type: "text" }; import b from "./a.json"; export default [a, b.x];`, { "/a.json": `{"x":1}` }))
        .toEqual([`{"x":1}`, 1]);
    });

    it("a dynamic import has a type too", async () => {
      expect(await value(`export default (await import("./a.md", { with: { type: "text" } })).default;`, { "/a.md": "# a" })).toBe("# a");
    });

    for (const [name, text] of [["a.yaml", "x: 1"], ["a.toml", "x = 1"], ["a.jsonc", `{ /* a */ "x": 1, }`], ["a.json5", "{ x: 1 }"]] as const) {
      it(`reads ${name}`, async () => {
        expect(await value(`import a from "./${name}"; export default a;`, { [`/${name}`]: text })).toEqual({ x: 1 });
      });
    }

    it("?raw, ?inline and ?url", async () => {
      const files = { "/a.css": "a { color: red }", "/a.svg": "<svg/>" };
      const [raw, inline, url] = await value(`import a from "./a.css?raw"; import b from "./a.css?inline"; import c from "./a.svg?url"; export default [a, b, c];`, files);
      expect(raw).toBe(files["/a.css"]);
      expect(inline.replaceAll(/\s/gu, "")).toContain("a{color:red");
      expect(url).toMatch(/^data:image\/svg\+xml/u);
    });

    describe("WebAssembly", () => {
      const files = { "/add.wasm": add, "/imports.wasm": imports, "/env.js": "export const twice = (value) => value * 2;" };

      it("import source gives one module, also for import.source()", async () => {
        const [one, two] = await value(`import source a from "./add.wasm"; export default [a, await import.source("./add.wasm")];`, files);
        expect(one).toBeInstanceOf(WebAssembly.Module);
        expect(one).toBe(two);
      });

      it("a named import runs the module", async () => {
        expect(await value(`import { add } from "./add.wasm"; import * as all from "./add.wasm"; export default [add(1, 2), all.add(3, 4)];`, files)).toEqual([3, 7]);
      });

      it("connects the imports of the module", async () => {
        expect(await value(`import { run } from "./imports.wasm"; export default run();`, files)).toBe(42);
      });

      it("?init waits for the caller", async () => {
        expect((await value(`import init from "./add.wasm?init"; export default await init();`, files)).exports.add(1, 2)).toBe(3);
      });

      it("works where a module cannot wait", async () => {
        const { js } = await bundle(engine, { "/index.tsx": `import { add } from "./add.wasm"; globalThis.sum = add(1, 2);`, ...files }, { esbuild: { format: "iife" } });
        (0, eval)(js);
        expect((globalThis as { sum?: number }).sum).toBe(3);
      });

      it("says that a file is not WebAssembly", async () => {
        const failed = await bundle(engine, { "/index.tsx": `import source a from "./a.wasm"; export default a;`, "/a.wasm": "no" }).catch((error) => error);
        expect(String(failed.messages ?? failed)).toContain("not a WebAssembly file");
      });
    });
  });

  describe(`26 · Syntax of TypeScript, with ${engine.name}`, () => {
    const value = async (source: string, files: FilesType = {}, target?: string) =>
      (await run((await bundle(engine, { "/index.tsx": source, ...files }, { esbuild: { target } })).js)).default;

    for (const target of [undefined, "esnext", "es2026", "es2022"]) {
      it(`decorators and accessors run, for ${target ?? "the default target"}`, async () => {
        const source = `const init = (_: unknown, { addInitializer }: ClassMethodDecoratorContext) => { addInitializer(function () { (this as A).b = 2; }); };
          class A { accessor a = 1; declare b: number; @init run() {} } const found = new A(); export default [found.a, found.b];`;
        expect(await value(source, {}, target)).toEqual([1, 2]);
      });
    }
    it("import defer", async () => {
      expect(await value(`import defer * as a from "./a.ts"; export default a.x;`, { "/a.ts": "export const x = 1;" })).toBe(1);
    });
    it("./a.js means ./a.ts, and a real ./a.js wins", async () => {
      const source = `import { x } from "./a.js"; import { y } from "./b.js"; export default [x, y];`;
      expect(await value(source, { "/a.ts": "export const x = 1;", "/b.js": "export const y = 'js';", "/b.ts": "export const y = 'ts';" })).toEqual([1, "js"]);
    });
  });
}

describe("26 · Rewrite only new syntax", () => {
  for (const code of [
    `import source from "./a.js";`,
    `import defer from "./a.js";`,
    `import { source, defer } from "./a.js";`,
    `import source, { a } from "./a.js";`,
    `import url from "./a.wasm";`,
    `const a = { import: { source: 1 } };`,
  ]) it(`keeps ${code}`, () => expect(rewriteImports(code, { defer: false })).toBe(code));

  it("reads code without spaces", () => {
    expect(rewriteImports(`import*as a from"./a.wasm";export{b}from"./a.wasm"`, { defer: true })).toBe(`import*as a from"./a.wasm?instance";export{b}from"./a.wasm?instance"`);
  });

  it("reads the names in a WASM file", () => {
    expect(readWasm(imports)).toEqual({ imports: ["./env.js"], exports: ["run"] });
  });
});
