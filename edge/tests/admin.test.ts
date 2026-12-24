import { describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";

import { deny } from "../admin.ts";

const request = (authorization?: string, url = "https://edge.test/") => new Request(url, { headers: authorization ? { Authorization: authorization } : {} });

describe("deny", () => {
  it("lets a request with the token through", async () => {
    expect(await deny(request("Bearer secret"), "secret")).toBeUndefined();
  });

  const refused: [string, Request, string | undefined][] = [
    ["no token", request(), "secret"],
    ["another token", request("Bearer other"), "secret"],
    ["only the start of the token", request("Bearer sec"), "secret"],
    ["another scheme", request("Basic secret"), "secret"],
    ["the token in the URL", request(undefined, "https://edge.test/?token=secret"), "secret"],
    ["any token when the host has none", request("Bearer undefined"), undefined],
    ["an empty token when the host has an empty one", request("Bearer "), ""],
  ];
  for (const [name, input, token] of refused) {
    it(`refuses ${name}`, async () => {
      const response = await deny(input, token);
      expect(response?.status).toBe(401);
      expect(response?.headers.get("WWW-Authenticate")).toContain("Bearer");
    });
  }
});
