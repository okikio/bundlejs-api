import { describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { createSpaces } from "./spaces.ts";

/** Spaces that write down what happens. */
function open(idle?: number) {
  const events: string[] = [];
  const spaces = createSpaces({
    idle,
    open: (tenant) => {
      events.push(`open ${tenant}`);
      return { fetch: () => new Response(tenant), [Symbol.asyncDispose]: () => Promise.resolve(void events.push(`close ${tenant}`)) };
    },
  });
  const ask = (tenant: string) => spaces.use(tenant, async (space) => await (await space.fetch(new Request("https://a.com"))).text());
  return { events, spaces, ask };
}

describe("spaces", () => {
  it("opens one for each tenant, also when two requests come together", async () => {
    const { events, ask } = open();
    expect(await Promise.all([ask("a"), ask("a"), ask("b")])).toEqual(["a", "a", "b"]);
    expect(events).toEqual(["open a", "open b"]);
  });
  it("closes the one that waited the longest", async () => {
    const { events, ask } = open(2);
    for (const tenant of ["a", "b", "a", "c"]) await ask(tenant);
    expect(events).toEqual(["open a", "open b", "open c", "close b"]);
  });
  it("closes after the last request, and a new request gets a new space", async () => {
    const { events, spaces, ask } = open();
    const { promise, resolve } = Promise.withResolvers<void>();
    const slow = spaces.use("a", () => promise);
    const closing = spaces.close("a");
    await ask("a");
    expect(events).toEqual(["open a", "open a"]);
    resolve();
    await Promise.all([slow, closing]);
    expect(events).toEqual(["open a", "open a", "close a"]);
    await spaces[Symbol.asyncDispose]();
    expect(events.filter((event) => event === "close a").length).toBe(2);
    await expect(ask("a")).rejects.toThrow("closed");
  });
  it("tries again after a space that did not open", async () => {
    let attempts = 0;
    const spaces = createSpaces({ open: () => { if (++attempts === 1) throw new Error("no database"); return { fetch: () => new Response("ok"), [Symbol.asyncDispose]: () => Promise.resolve() }; } });
    await expect(spaces.use("a", () => 1)).rejects.toThrow("no database");
    expect(await spaces.use("a", () => 2)).toBe(2);
  });
  it("keeps the space after a request that failed", async () => {
    const { events, spaces, ask } = open();
    await expect(spaces.use("a", () => { throw new Error("bad request"); })).rejects.toThrow("bad request");
    await ask("a");
    expect(events).toEqual(["open a"]);
  });
});
