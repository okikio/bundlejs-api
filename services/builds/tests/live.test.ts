/** Real packages from the real registry. Fails when npm, unpkg or JSR change something that a build depends on. */
import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { open } from "./fixtures/service.ts";

describe("live", () => {
  for (const q of ["react@19.2.0,react-dom@19.2.0/client", "clsx@2.1.1,clsx@1.2.1", "jsr:@std/bytes@1", "three@0.170.0"]) {
    it(q, async () => {
      await using api = open(new FetchCache(), { wait: 120_000 });
      const reply = await api.get(`/v1/builds?q=${encodeURIComponent(q)}`);
      const build = await reply.json();
      console.log(q, build.packages, build.size, Math.round(build.duration), build.messages ?? build.detail ?? "");
      expect(reply.status).toBe(200);
      if (q.startsWith("react")) {
        const code = await (await api.get(build.links.output)).text();
        expect([...new Set(code.match(/\b19\.\d+\.\d+\b/g))]).toEqual(["19.2.0"]);
      }
    });
  }
});
