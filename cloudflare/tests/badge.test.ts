/** PNG badges in workerd, where the WASM and the font come from the Worker itself. */
import { deepEqual, notDeepEqual } from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { unstable_dev } from "wrangler";

const path = (name: string) => new URL(`./badge/${name}`, import.meta.url).pathname;
const badge = (text: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="20"><text y="14" font-family="Verdana" font-size="11">${text}</text></svg>`;

describe("PNG badges in workerd", () => {
  let worker: Awaited<ReturnType<typeof unstable_dev>>;
  before(async () => {
    worker = await unstable_dev(path("worker.ts"), { config: path("wrangler.jsonc"), logLevel: "error", experimental: { disableExperimentalWarning: true } });
  });
  after(() => worker.stop());
  const draw = async (text: string) => Buffer.from(await (await worker.fetch("http://worker/", { method: "POST", body: badge(text) })).arrayBuffer());

  it("draws text with the font of the Worker", async () => {
    const [one, two] = await Promise.all([draw("aaaa"), draw("bbbb")]);
    deepEqual([one!.toString("latin1", 1, 4), one!.readUInt32BE(16), one!.readUInt32BE(20)], ["PNG", 120, 40]);
    notDeepEqual(one, two);
  });
});
