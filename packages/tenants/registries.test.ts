import { describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { createFetch, isPublic, readNpmrc, RegistryError } from "./registries.ts";

describe("an .npmrc", () => {
  it("gives addresses and tokens apart", () => {
    expect(readNpmrc("# ours\n@acme:registry=https://npm.acme.com:8443/private/\n//npm.acme.com:8443/private/:_authToken=abc\n")).toEqual({
      registry: { scopedRegistries: { "@acme": "https://npm.acme.com:8443/private/" } },
      tokens: { "npm.acme.com:8443/private/": "abc" },
    });
  });
  for (const [reason, text] of Object.entries({
    "a variable": "//npm.acme.com/:_authToken=${NPM_TOKEN}",
    "a password": "registry=https://npm.acme.com/\n//npm.acme.com/:_password=c2VjcmV0",
    "a password in the address": "registry=https://me:secret@npm.acme.com/",
    "a private address": "registry=https://npm.internal/",
    "no encryption": "registry=http://npm.acme.com/",
    "nothing in it": "save-exact=true",
  })) {
    it(`is refused with ${reason}, without the secret in the message`, () => {
      expect(() => readNpmrc(text)).toThrow(RegistryError);
      try {
        readNpmrc(text);
      } catch (error) {
        expect((error as Error).message).not.toMatch(/c2VjcmV0|secret/u);
      }
    });
  }
});

describe("a public address", () => {
  it("is https with a name", () => expect(isPublic(new URL("https://registry.npmjs.org/react"))).toBe(true));
  for (const url of ["http://a.com", "https://127.0.0.1", "https://2130706433", "https://0x7f.1", "https://169.254.169.254/latest", "https://[::1]", "https://localhost", "https://db.internal", "https://db.internal.", "https://intranet", "https://me:pass@a.com"]) {
    it(`is not ${url}`, () => expect(isPublic(new URL(url))).toBe(false));
  }
});

describe("the fetch of a space", () => {
  /** A network in memory. It writes down each request with its token. */
  function network(pages: Record<string, string | Response>) {
    const seen: string[] = [];
    const send = ((request: Request) => {
      seen.push(`${request.url} ${request.headers.get("authorization") ?? "-"}`);
      const page = pages[request.url];
      if (page === undefined) return Promise.resolve(new Response("no", { status: 404 }));
      return Promise.resolve(typeof page === "string" ? new Response(null, { status: 302, headers: { location: page } }) : page);
    }) as typeof fetch;
    return { seen, send };
  }
  const tokens = { "npm.acme.com/private/": "abc" };

  it("sends a token only to its registry", async () => {
    const { seen, send } = network({});
    const get = createFetch({ tokens, send });
    for (const url of ["https://npm.acme.com/private/x", "https://npm.acme.com/public/x", "https://npm.acme.com.evil.com/private/x", "https://registry.npmjs.org/x"]) await get(url);
    expect(seen).toEqual(["https://npm.acme.com/private/x Bearer abc", "https://npm.acme.com/public/x -", "https://npm.acme.com.evil.com/private/x -", "https://registry.npmjs.org/x -"]);
  });
  it("does not take the token along to another server", async () => {
    const { seen, send } = network({ "https://npm.acme.com/private/x.tgz": "https://files.example.com/x.tgz", "https://files.example.com/x.tgz": new Response("file") });
    expect(await (await createFetch({ tokens, send })("https://npm.acme.com/private/x.tgz")).text()).toBe("file");
    expect(seen).toEqual(["https://npm.acme.com/private/x.tgz Bearer abc", "https://files.example.com/x.tgz -"]);
  });
  it("does not follow a server to a private address", async () => {
    const { seen, send } = network({ "https://evil.com/x": "http://169.254.169.254/latest/meta-data" });
    await expect(createFetch({ send })("https://evil.com/x")).rejects.toThrow(RegistryError);
    expect(seen.length).toBe(1);
  });
  it("stops in a circle", async () => {
    const { send } = network({ "https://a.com/x": "/x" });
    await expect(createFetch({ send })("https://a.com/x")).rejects.toThrow("More than 5 redirects");
  });
});
