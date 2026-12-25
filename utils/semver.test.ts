import { describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { parse, parseRange, satisfies, tryParseRange } from "./semver.ts";

describe("a range with a tag in it", () => {
  const accepts = (version: string, range: string) => satisfies(parse(version), parseRange(range));

  it("uses the choices that are ranges", () => {
    const range = ">=3.0.0 || insiders || >=4.0.0-alpha.20";
    expect(accepts("4.1.0", range)).toBe(true);
    expect(accepts("2.0.0", range)).toBe(false);
  });
  it("does not change other ranges", () => {
    expect(accepts("1.5.0", "^1.0.0 || ^3.0.0")).toBe(true);
    expect(accepts("2.0.0", "^1.0.0 || ^3.0.0")).toBe(false);
  });
  it("refuses a text without a range", () => {
    expect(() => parseRange("insiders || next")).toThrow();
    expect(tryParseRange("insiders")).toBeUndefined();
  });
});
