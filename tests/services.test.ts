import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import * as badges from "@bundle/badges";
import * as builds from "@bundle/builds";
import * as legacy from "@bundle/legacy";
import * as packages from "@bundle/packages";
import { create, ProductDefinition } from "@bundle/gateway";
import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { leafEndpoints } from "@okikio/server/service";
import { open } from "../services/builds/tests/fixtures/service.ts";

const root = new URL("../services/", import.meta.url);

/** List the files below a folder, relative to it. */
function files(folder: URL, prefix = ""): string[] {
  return [...Deno.readDirSync(folder)].flatMap(({ name, isDirectory }) =>
    isDirectory ? name === "node_modules" ? [] : files(new URL(`${name}/`, folder), `${prefix}${name}/`) : [prefix + name]
  );
}

describe("structure", () => {
  it("each route of a service is mounted in the gateway", () => {
    const mounted = new Set(ProductDefinition.services.flatMap(({ target }) => leafEndpoints(target.endpoints)));
    for (const { Definition } of [badges, builds, legacy, packages]) {
      for (const endpoint of leafEndpoints(Definition.endpoints)) expect([endpoint.id, mounted.has(endpoint)]).toEqual([endpoint.id, true]);
    }
  });

  it("each operation of a finished service has a handler beside its definition", () => {
    const all = files(root);
    const finished = all.filter((file) => file.endsWith("/endpoint.handlers.ts")).map((file) => file.split("/")[0]);
    expect(finished).toContain("builds");
    const operations = all.filter((file) => finished.includes(file.split("/")[0]) && file.endsWith(".definition.ts"));
    for (const file of operations) expect(all).toContain(file.replace(".definition.ts", ".handler.ts"));
  });
});

describe("builds behind the gateway", () => {
  it("builds source from a POST and serves its output", async () => {
    await using builds = open(new FetchCache({ fetch: () => Promise.reject(new Error("no network")) }));
    const none = () => new Response(null, { status: 500 });
    const app = create({ builds: builds.fetch, packages: none, badges: none, legacy: none });

    const reply = await app.fetch(new Request("https://api.test/v1/builds", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source: "export const answer: number = 6 * 7;" }),
    }));
    expect(reply.status).toBe(200);

    const { links } = await reply.json();
    const output = await app.fetch(new Request(`https://api.test${links.output}`));
    expect(output.headers.get("content-type")).toContain("text/javascript");
    expect(output.headers.get("cache-control")).toBe("public, max-age=86400");
    expect(await output.text()).toContain("answer");
  });
});
