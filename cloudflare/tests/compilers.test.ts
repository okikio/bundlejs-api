/**
 * Compilers in a Dynamic Worker, in the runtime of Cloudflare Workers.
 *
 * It refuses three things that compilers do elsewhere: WASM from bytes, `new Function`, and here also the network.
 */
import { equal, match } from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { unstable_dev } from "wrangler";

/** `(a, b) => a + b` */
const ADD = "AGFzbQEAAAABBwFgAn9/AX8DAgEABwcBA2FkZAAACgkBBwAgACABags=";

describe("compilers in workerd", () => {
  let worker: Awaited<ReturnType<typeof unstable_dev>>;
  before(async () => {
    const config = new URL("./compilers/wrangler.jsonc", import.meta.url).pathname;
    worker = await unstable_dev(new URL("./compilers/worker.ts", import.meta.url).pathname, {
      config, logLevel: "error", experimental: { disableExperimentalWarning: true },
    });
  });
  after(() => worker.stop());

  /** Build one file that is the word `hello`, with this compiler. */
  async function compile(code: string): Promise<{ js?: string; css?: string; error?: string }> {
    const reply = await worker.fetch("http://worker/", {
      method: "POST",
      body: JSON.stringify({
        files: { "/index.tsx": `import value from "./a.word"; console.log(value);`, "/a.word": "hello", "/tool.ts": code },
        config: { compilers: [{ files: "**/*.word", use: "/tool.ts", loader: "js" }] },
      }),
    });
    return await reply.json() as { js?: string; css?: string; error?: string };
  }
  const say = (value: string) => `({ code: "export default " + JSON.stringify(${value}) })`;

  it("a compiler of the project makes JavaScript and CSS", async () => {
    const { js, css } = await compile(`export default ({ code }) => ({ code: "export default " + JSON.stringify(code.toUpperCase()), css: "b { color: red }" });`);
    match(js!, /"HELLO"/u);
    equal(css!.trim(), "b{color:red}");
  });

  for (const [name, start] of Object.entries({
    "instantiate": "(await WebAssembly.instantiate(bytes)).instance",
    "compile": "await WebAssembly.instantiate(await WebAssembly.compile(bytes), {})",
    "new Module": "new WebAssembly.Instance(new WebAssembly.Module(bytes))",
    "instantiateStreaming": `(await WebAssembly.instantiateStreaming(new Response(bytes, { headers: { "content-type": "application/wasm" } }))).instance`,
  })) {
    it(`starts WASM from bytes: ${name}`, async () => {
      const { js, error } = await compile(`
        const bytes = Uint8Array.from(atob("${ADD}"), (text) => text.charCodeAt(0));
        export default async () => { const { exports } = ${start}; return ${say("exports.add(40, 2)")}; };`);
      equal(error, undefined);
      match(js!, /42/u);
    });
  }
  it("says why WASM from another place does not start", async () => {
    match((await compile(`export default async () => { await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); };`)).error!, /only runs WASM that is a file/u);
  });

  it("can make a function from text while it starts", async () => {
    match((await compile(`const make = new Function("return 'made'"); export default () => ${say("make()")};`)).js!, /"made"/u);
  });
  it("has no network", async () => {
    match((await compile(`export default async () => { await fetch("https://example.com"); return ${say("1")}; };`)).error!, /\/a\.word: .*not permitted to access the internet/u);
  });
  it("names the file of an error", async () => {
    match((await compile(`export default () => { throw new Error("it is bad"); };`)).error!, /\/a\.word: it is bad/u);
  });
});
