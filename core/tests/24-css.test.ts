/**
 * Scenario 24: CSS gives the same result on every engine.
 *
 * rolldown has no CSS bundler, so esbuild bundles its CSS. These tests compare the two.
 */
import { afterAll, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import * as rolldown from "rolldown";
import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { build, Esbuild, setFile, useFileSystem } from "../mod.ts";
import { Rolldown } from "../engine/rolldown/rolldown.ts";

const esbuild = new Esbuild();
const engines = [esbuild, new Rolldown(rolldown, { css: esbuild })];
afterAll(() => esbuild[Symbol.asyncDispose]());

const PIXEL = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (char) => char.charCodeAt(0));

/** Everything that the internet has in these tests. */
const web: Record<string, [string | Uint8Array, string]> = {
  "https://unpkg.com/icons@1.0.0/icons.css": [`@font-face{font-family:i;src:url(fonts/i.woff2?#iefix)} .i{background:url("../icons@1.0.0/i.svg")}`, "text/css"],
  "https://unpkg.com/icons@1.0.0/fonts/i.woff2": [PIXEL, "font/woff2"],
  "https://unpkg.com/icons@1.0.0/i.svg": ["<svg/>", "image/svg+xml"],
  "https://unpkg.com/reset@1.0.0/reset.css": ["html{margin:0}", "text/css"],
};
const manifest = (name: string) => ({ name, version: "1.0.0", main: `${name}.css`, dist: { unpackedSize: 1 } });
const cache = new FetchCache({
  fetch: (input) => {
    const url = String(input instanceof Request ? input.url : input);
    const [, name, version] = /^https:\/\/registry\.npmjs\.\w+\/([\w-]+)(\/.+)?$/u.exec(url) ?? [];
    if (name === "icons" || name === "reset") {
      return Promise.resolve(Response.json(version ? manifest(name) : { versions: { "1.0.0": manifest(name) }, "dist-tags": { latest: "1.0.0" } }));
    }
    const found = web[url];
    return Promise.resolve(found ? new Response(found[0] as BodyInit, { headers: { "content-type": found[1] } }) : new Response("no", { status: 404 }));
  },
});

for (const engine of engines) {
  describe(`24 · CSS, with ${engine.name}`, () => {
    async function bundle(sources: Record<string, string>, { minify = true, entry = "/index.tsx" } = {}) {
      const files = await useFileSystem();
      for (const [path, content] of Object.entries(sources)) await setFile(files, path, content);
      await using built = await build({ entryPoints: [entry], esbuild: { minify, logLevel: "silent", metafile: true } }, { engine, files, cache });
      const read = (extension: string) => built.contents.find(({ path }) => path.endsWith(extension))?.text.trim() ?? "";
      return { js: read(".js"), css: read(".css"), metafile: built.metafile! };
    }
    const run = (code: string) => import(`data:text/javascript,${encodeURIComponent(code)}`);

    it("keeps the order of the imports, and writes each file once", async () => {
      const { css, js } = await bundle({
        "/index.tsx": `import "./b.css"; import "./part.ts"; import "./b.css"; export const x = 1;`,
        "/part.ts": `import "./a.css";`,
        "/a.css": `@import "./c.css"; a { color: red }`,
        "/b.css": `b { color: rgb(0, 0, 255) }`,
        "/c.css": `c { color: green }`,
      });
      expect(css).toBe("b{color:#00f}c{color:green}a{color:red}");
      expect(js).not.toContain("color");
      expect((await run(js)).x).toBe(1);
    });

    it("gives the class names of a CSS module to JavaScript", async () => {
      const { js, css } = await bundle({
        "/index.tsx": `import all, { btn } from "./a.module.css"; import other from "./deep/a.module.css"; export { all, btn, other };`,
        "/a.module.css": `.btn { color: red } .big-btn { composes: btn; color: blue } .delete { color: pink }`,
        "/deep/a.module.css": `.btn { color: green }`,
      });
      const { all, btn, other } = await run(js);
      expect(Object.keys(all).sort()).toEqual(["big-btn", "btn", "delete"]);
      expect(btn).toBe(all.btn);
      expect(other.btn).not.toBe(all.btn);
      expect(css).toContain(`.${all.btn}{color:red}`);
      expect(css).toContain(`.${all["big-btn"].split(" ").at(-1)}{color:#00f}`);
      expect(css).toContain(`.${other.btn}{color:green}`);
    });

    it("finds a file of a package beside its CSS", async () => {
      const { css } = await bundle({ "/index.tsx": `import "icons"; export const x = 1;` });
      expect(css).toContain("url(data:font/woff2;base64,iVBOR");
      expect(css).toContain("url(data:image/svg+xml,<svg/>)");
    });

    it("keeps what the browser reads itself", async () => {
      const source = "a{b:url(data:image/gif;base64,AAAA);c:url(#id)}";
      const { css } = await bundle({ "/index.tsx": `import "./a.css"; export const x = 1;`, "/a.css": source });
      expect(css).toBe(source);
    });

    it("imports a package from CSS, with and without a tilde", async () => {
      const { css } = await bundle({ "/index.tsx": `import "./a.css"; export const x = 1;`, "/a.css": `@import "reset"; @import "~reset/reset.css"; a { b: c }` });
      expect(css).toBe("html{margin:0}a{b:c}");
    });

    it("an SVG is text for JavaScript, and a URL for CSS", async () => {
      const { js, css } = await bundle({ "/index.tsx": `import "./a.css"; import svg from "./i.svg"; export { svg };`, "/i.svg": "<svg/>", "/a.css": `a { b: url(i.svg) }` });
      expect((await run(js)).svg).toBe("<svg/>");
      expect(css).toContain("data:image/svg+xml");
    });

    it("describes the CSS in the metafile", async () => {
      const { metafile, css } = await bundle({ "/index.tsx": `import "./a.css"; import s from "./b.module.css"; export default s.b;`, "/a.css": "a{b:c}", "/b.module.css": ".b{c:d}" });
      const [, output] = Object.entries(metafile.outputs).find(([path]) => path.endsWith(".css"))!;
      expect(Object.keys(output.inputs)).toEqual(["virtual-filesystem:/a.css", "virtual-filesystem:/b.module.css"]);
      expect(output.bytes).toBe(css.length + 1);
      expect(Object.values(metafile.outputs).filter(({ cssBundle }) => cssBundle).length).toBe(1);
    });

    it("reads a module from its own specifier", async () => {
      const { js, css } = await bundle({ "/index.tsx": `import "data:text/css,a{b:c}"; import json from "data:application/json;base64,eyJhIjoxfQ=="; export { json };` });
      expect([css, (await run(js)).json]).toEqual(["a{b:c}", { a: 1 }]);
    });

    it("says where an error in CSS is", async () => {
      const failed = await bundle({ "/index.tsx": `import "./a.css";`, "/a.css": `a { b: url(./nope.woff2) }` }).catch((error) => error);
      expect(failed.messages.join()).toContain("nope.woff2");
    });
  });
}

describe("24 · rolldown without a CSS engine", () => {
  it("says how to add one", async () => {
    const files = await useFileSystem();
    await setFile(files, "/index.tsx", `import "./a.css";`);
    await setFile(files, "/a.css", "a{b:c}");
    const failed = await build({ entryPoints: ["/index.tsx"], esbuild: { logLevel: "silent" } }, { engine: new Rolldown(rolldown), files, cache }).catch((error) => error);
    expect(String(failed.messages ?? failed)).toContain("css: new Esbuild()");
  });
});
