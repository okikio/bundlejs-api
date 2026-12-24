/**
 * What does the `/v1` service add to a request?
 *
 * Decision: is the contract (input check, output check, problems) cheap enough
 * for the most common request, which returns a saved build?
 *
 * - **Timed:** one request, until the body is read. No network, no engine.
 * - **Baseline:** a handler that reads the same saved build and sends it as
 *   JSON, without any check. The difference is the price of the contract.
 */
import { bench, do_not_optimize, group, run } from "mitata";

import { type ApiHost, createApi, type PlanType } from "@bundle/api";
import { MemoryBuilds } from "@bundle/api/builds/memory";

const host: ApiHost = {
  engine: { name: "fixture", version: "1.0.0" },
  config: { ADMIN_TOKEN: undefined, BUILD_WAIT_MS: 1_000 },
  builds: new MemoryBuilds(() => Promise.resolve({ state: "done", output: "export {}", modules: [], result: { size: { raw: 9, compressed: 9, compression: "gzip" }, duration: 1, warnings: [] } })),
};
await using api = createApi(host);

const body = JSON.stringify({ source: "export const answer = 42;" });
const create = () => api.fetch(new Request("https://api.test/v1/builds", { method: "POST", body, headers: { "content-type": "application/json" } }));
const saved = await (await create()).json();
if (saved.state !== "done") throw new Error("The fixture is not a finished build");

const url = `https://api.test${saved.links.self}`;
const read = async (reply: Response | Promise<Response>) => (await reply).text();

/** The baseline returns the same body, so both sides send the same bytes. */
const plain = async (request: Request) => {
  const job = await host.builds.get(new URL(request.url).pathname.split("/").at(-1)!);
  if (job?.state !== "done") return new Response(null, { status: 404 });
  const { id, engine, packages } = job.plan as PlanType;
  return Response.json({ id, engine, packages, links: saved.links, state: "done", ...job.result });
};
const expected = JSON.stringify(saved, Object.keys(saved).sort());
for (const reply of [await read(api.fetch(new Request(url))), await read(plain(new Request(url)))]) {
  const value = JSON.parse(reply);
  if (JSON.stringify(value, Object.keys(value).sort()) !== expected) throw new Error("The handlers return different builds");
}

group("GET a saved build", () => {
  bench("plain handler, no checks", async () => do_not_optimize(await read(plain(new Request(url)))));
  bench("/v1 service", async () => do_not_optimize(await read(api.fetch(new Request(url)))));
});
group("other requests", () => {
  bench("POST a request for a saved build", async () => do_not_optimize(await read(create())));
  bench("reject an invalid request", async () => do_not_optimize(await read(api.fetch(new Request("https://api.test/v1/bundle?q=x&unknown=1")))));
});
group("start", () => {
  bench("open the service", async () => {
    await using opened = createApi(host);
    do_not_optimize(opened);
  });
});
await run();
