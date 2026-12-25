/** Each runtime gets the built-in modules and globals that it has, and packages for the others. */
import { afterAll, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { RUNTIMES, toBuiltin } from "../utils/runtimes.ts";
import { toPolyfill } from "../utils/polyfills.ts";
import { bundle, type FilesType, openEngines, run } from "./run.ts";

/** unpkg with only these files. Each package has one version. */
const VERSION = "0.19.2";
/** The registry and unpkg. A folder is a page, as on the real one. */
function open(files: Record<string, string>) {
  const versions = (name: string) => ({ name, "dist-tags": { latest: VERSION }, versions: { [VERSION]: JSON.parse(files[`/${name}/package.json`]!) } });
  const requests: string[] = [];
  const cache = new FetchCache({
    fetch: (input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const path = decodeURIComponent(url.pathname).replace(/(?<=.)@(?:latest|\^?0\.19\.2)(?=\/|$)/u, "");
      requests.push(url.href);
      if (url.hostname === "registry.npmjs.org") {
        const [, name = "", version] = /^\/((?:@[^/]+\/)?[^/]+)(\/.+)?$/u.exec(path) ?? [];
        return Promise.resolve(Response.json(version ? JSON.parse(files[`/${name}/package.json`]!) : versions(name)));
      }
      const type = path.endsWith(".json") ? "application/json" : "text/javascript";
      const found = files[path];
      const page = Object.keys(files).some((name) => name.startsWith(path.replace(/\/?$/u, "/")));
      const reply = found !== undefined
        ? new Response(found, { headers: { "content-type": type } })
        : page ? new Response("<!DOCTYPE html>", { headers: { "content-type": "text/html" } }) : new Response("no", { status: 404 });
      Object.defineProperty(reply, "url", { value: url.href });
      return Promise.resolve(reply);
    },
  });
  return { cache, requests };
}

const ADD = Uint8Array.fromBase64("AGFzbQEAAAABBwFgAn9/AX8DAgEABwcBA2FkZAAACgkBBwAgACABags=");

describe("runtimes", () => {
  const { engines, close } = openEngines();
  afterAll(close);

  it("knows the files of npm packages from the built-in modules", () => {
    expect(["path", "fs/promises", "node:test"].map(toBuiltin)).toEqual(["path", "fs/promises", "test"]);
    expect(["events/", "util/util.js", "process/browser.js", "test", "react"].map(toBuiltin)).toEqual(Array(5).fill(undefined));
  });

  it("has a package for each built-in module, except the ones that only a runtime can have", () => {
    expect([toPolyfill("path"), toPolyfill("test")]).toEqual(["path-browserify", undefined]);
    expect(toPolyfill("child_process")).toMatch(/^unenv@/u);
  });

  for (const engine of engines) {
    describe(engine.name, () => {
      const text = async (source: string, config: Parameters<typeof bundle>[2], files: FilesType = {}, cache?: FetchCache) =>
        (await bundle(engine, { "/index.tsx": source, ...files }, config, cache)).js;

      for (const runtime of ["node", "deno", "bun", "workerd", "electron"] as const) {
        it(`${runtime}: keeps a built-in module, with its prefix`, async () => {
          const js = await text(`import { join } from "path"; import fs from "node:fs"; export { join, fs };`, { runtime });
          expect(js).toMatch(/from ?"node:path"/u);
          expect(js).toMatch(/from ?"node:fs"/u);
        });

        it(`${runtime}: \`require\` works in an ES module`, async () => {
          const js = await text(
            `import value from "./a.cjs"; export default value;`,
            { runtime },
            { "/a.cjs": `const Events = require("events"); module.exports = [require("path").posix.join("a", "b"), new Events() instanceof Events];` },
          );
          expect((await run(js)).default).toEqual(["a/b", true]);
        });
      }

      it("node: `__dirname` is the folder of the output", async () => {
        const js = await text(`import value from "./a.cjs"; export default value;`, { runtime: "node" }, { "/a.cjs": "module.exports = __dirname;" });
        const file = await Deno.makeTempFile({ suffix: ".mjs" });
        await Deno.writeTextFile(file, js);
        expect(file.startsWith((await import(`file://${file}`)).default)).toBe(true);
        await Deno.remove(file);
      });

      it("edge-light: has only some built-in modules", async () => {
        const js = await text(`import e from "events"; import fs from "fs"; export { e, fs };`, { runtime: "edge-light" });
        expect(js).toMatch(/from ?"node:events"/u);
        expect(js).toMatch(/from ?"fs"/u);
      });

      it("keeps the modules of one runtime as imports", async () => {
        const js = await text(`export * from "cloudflare:workers"; export { Database } from "bun:sqlite";`, { runtime: "workerd" });
        expect(js).toMatch(/"cloudflare:workers"/u);
        expect(js).toMatch(/"bun:sqlite"/u);
      });

      it("workerd: a WASM file stays a file", async () => {
        const { js, built } = await bundle(engine, { "/index.tsx": `export { add } from "./add.wasm";`, "/add.wasm": ADD }, { runtime: "workerd" });
        const file = built.outputs.find(({ path }) => path.endsWith(".wasm"));
        expect(file?.contents).toEqual(ADD);
        expect(js).toContain(`".${file?.path}"`);
      });

      describe("with polyfills", () => {
        const packages = {
          "/buffer/package.json": `{ "name": "buffer", "version": "0.19.2", "main": "index.js" }`,
          "/buffer/index.js": `exports.Buffer = { from: (value) => "polyfill " + value };`,
          "/process/package.json": `{ "name": "process", "version": "0.19.2" }`,
          "/process/browser.js": `module.exports = { marker: "unused process" };`,
          "/timers-browserify/package.json": `{ "name": "timers-browserify", "version": "0.19.2", "main": "index.js" }`,
          "/timers-browserify/index.js": `exports.setImmediate = exports.clearImmediate = () => "unused timer";`,
          "/memfs/package.json": `{ "name": "memfs", "version": "0.19.2", "main": "index.js" }`,
          "/memfs/index.js": `exports.promises = { read: () => "from memfs" };`,
        };

        it("a browser gets the globals that the code uses, and no others", async () => {
          const js = await text(`export default Buffer.from("a");`, { runtime: "browser", polyfill: true }, {}, open(packages).cache);
          expect((await run(js)).default).toBe("polyfill a");
          expect(js).not.toContain("unused");
        });

        it("a local name is not the global", async () => {
          const js = await text(`const Buffer = { from: () => "mine" }; export default Buffer.from();`, { runtime: "browser", polyfill: true }, {}, open(packages).cache);
          expect((await run(js)).default).toBe("mine");
          expect(js).not.toContain("polyfill ");
        });

        it("`fs/promises` is a part of the package for `fs`", async () => {
          const js = await text(`import { read } from "node:fs/promises"; export default read();`, { runtime: "browser", polyfill: true }, {}, open(packages).cache);
          expect((await run(js)).default).toBe("from memfs");
        });

        const deno = { "/@deno/shim-deno/package.json": `{ "name": "@deno/shim-deno", "version": "0.19.2", "main": "index.js" }`, "/@deno/shim-deno/index.js": `exports.Deno = { cwd: () => "shim" };` };
        it("code for Deno runs in Node", async () => {
          const { cache } = open(deno);
          const js = await text(`export default Deno.cwd();`, { runtime: "node", polyfill: true }, {}, cache);
          expect((await run(js)).default).toBe("shim");
        });
        it("code that asks for Deno first does not get the shim", async () => {
          const js = await text(`export default typeof Deno === "undefined" ? "node" : Deno.cwd();`, { runtime: "node", polyfill: true });
          expect(js).not.toContain("shim");
        });
      });

      it("an alias can name another version of the same package", async () => {
        const { cache } = open({ "/one/package.json": `{ "name": "one", "version": "0.19.2", "main": "index.js" }`, "/one/index.js": `module.exports = "one";` });
        const js = await text(`import one from "one"; export default one;`, { alias: { one: `one@${VERSION}` } }, {}, cache);
        expect((await run(js)).default).toBe("one");
      });

      describe("packages", () => {
        const main = (name: string, more = {}) => ({ [`/${name}/package.json`]: JSON.stringify({ name, version: VERSION, main: "index.js", ...more }) });

        it("`browser` can leave out one import, and the package stays", async () => {
          const { cache } = open({ ...main("one", { browser: { fs: false } }), "/one/index.js": `module.exports = Object.keys(require("fs").default ?? {}).length;` });
          const js = await text(`import one from "one"; export default one;`, {}, {}, cache);
          expect((await run(js)).default).toBe(0);
        });

        it("`browser` can replace a built-in module with a file", async () => {
          const { cache } = open({ ...main("one", { browser: { crypto: "./web.js" } }), "/one/index.js": `module.exports = require("crypto");`, "/one/web.js": `module.exports = "web";` });
          expect((await run(await text(`import one from "one"; export default one;`, {}, {}, cache))).default).toBe("web");
        });

        it("`require` reads the file for a browser, and not `main`", async () => {
          const { cache } = open({ ...main("one", { browser: "web.js" }), "/one/index.js": `module.exports = "node";`, "/one/web.js": `module.exports = "web";` });
          expect((await run(await text(`export default require("one");`, {}, {}, cache))).default).toBe("web");
        });

        it("a folder is its `index.js`, and not the page of the CDN", async () => {
          const { cache } = open({ ...main("one", { main: "lib/a.js" }), "/one/index.js": `module.exports = "index";`, "/one/lib/a.js": `module.exports = require("../");` });
          expect((await run(await text(`import one from "one"; export default one;`, {}, {}, cache))).default).toBe("index");
        });

        it("a file is in the output once, with and without its extension", async () => {
          const { cache } = open({ ...main("one"), "/one/index.js": `module.exports = require("./a") === require("./a.js");`, "/one/a.js": `module.exports = {};` });
          expect((await run(await text(`import one from "one"; export default one;`, {}, {}, cache))).default).toBe(true);
        });
      });
    });
  }

  it("each runtime names a platform", () => {
    for (const { resolve } of Object.values(RUNTIMES)) expect(resolve.platform).toBeDefined();
  });
});
