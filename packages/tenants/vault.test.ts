import { describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { createVault, SealError } from "./vault.ts";

const key = (fill: number) => new Uint8Array(32).fill(fill);
const place = { tenant: "team_1", name: "npmrc" };

describe("vault", () => {
  const vault = createVault({ keys: { old: key(1), new: key(2) }, current: "new" });

  it("opens what it sealed, and never seals the same way twice", async () => {
    const [one, two] = [await vault.seal(place, "a token ✓"), await vault.seal(place, "a token ✓")];
    expect(one).not.toBe(two);
    expect(one).not.toContain("token");
    expect(await vault.open(place, one)).toBe("a token ✓");
  });
  it("refuses a secret that somebody moved to another tenant, or to another name", async () => {
    const sealed = await vault.seal(place, "secret");
    await expect(vault.open({ ...place, tenant: "team_2" }, sealed)).rejects.toThrow(SealError);
    await expect(vault.open({ ...place, name: "other" }, sealed)).rejects.toThrow(SealError);
    // The same letters, cut in another place
    await expect(vault.open({ tenant: "team_1n", name: "pmrc" }, sealed)).rejects.toThrow(SealError);
  });
  it("refuses a text that was changed", async () => {
    const [version, id, nonce, bytes] = (await vault.seal(place, "secret")).split(".") as [string, string, string, string];
    const changed = (bytes[0] === "A" ? "B" : "A") + bytes.slice(1);
    for (const text of [[version, id, nonce, changed], [version, "old", nonce, bytes], ["v2", id, nonce, bytes], [version, "gone", nonce, bytes], [""]]) {
      await expect(vault.open(place, text.join("."))).rejects.toThrow(SealError);
    }
  });
  it("still opens with the old key after a change of keys, and says so", async () => {
    const sealed = await createVault({ keys: { old: key(1) }, current: "old" }).seal(place, "secret");
    expect(await vault.open(place, sealed)).toBe("secret");
    expect(vault.isCurrent(sealed)).toBe(false);
    expect(vault.isCurrent(await vault.seal(place, "secret"))).toBe(true);
  });
  it("refuses keys that are too short or absent", () => {
    expect(() => createVault({ keys: { a: new Uint8Array(16) }, current: "a" })).toThrow(RangeError);
    expect(() => createVault({ keys: { a: key(1) }, current: "b" })).toThrow(TypeError);
  });
});
