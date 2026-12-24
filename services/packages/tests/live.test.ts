import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { create } from "@bundle/packages/handlers";

/** Real registries. Run it by hand, because a registry that is down must not stop a pull request. */
describe("live packages", () => {
  for (const [address, file, type] of [
    ["react/19.2.0", "index.js", "text/javascript"],
    ["@tanstack%2Freact-query/5", "src%2FuseQuery.ts", "text/plain"],
    ["jsr:@std%2Fbytes/1", "concat.js", "text/javascript"],
  ] as const) {
    it(address, async () => {
      await using service = create({ cache: new FetchCache() });
      const get = (path: string) => service.fetch(new Request(`https://packages.internal/v1/packages/${path}`));
      const found = await (await get(address)).json();
      expect(found.manifest.version).toBe(found.version);
      const reply = await get(`${address}/files/${file}`);
      expect([reply.status, reply.headers.get("content-type")]).toEqual([200, `${type}; charset=UTF-8`]);
      expect((await reply.bytes()).length).toBe(found.files.find(({ path }: { path: string }) => path === decodeURIComponent(file)).bytes);
    });
  }
});
