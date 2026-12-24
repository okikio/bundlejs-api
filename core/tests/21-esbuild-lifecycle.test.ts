/**
 * Scenario 21: starting and stopping esbuild while builds arrive.
 *
 * A server gets requests before esbuild has started, and esbuild rejects a
 * second `initialize()`. These tests hold for any mix of starts, builds and
 * stops.
 *
 * @see docs/scenarios/21-esbuild-lifecycle.md
 */
import { afterEach, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";

import { Esbuild } from "../engine/esbuild/esbuild.ts";
import { buildWithEntry, engine as shared } from "./helpers.ts";

/** The engine of the helpers, because esbuild runs once per process. */
const engine = shared as Esbuild;
const other = !(shared instanceof Esbuild);

const stop = () => engine[Symbol.asyncDispose]();

describe("21 · Esbuild lifecycle", { ignore: other }, () => {
  afterEach(stop);

  it("starts once for builds that arrive before it is ready", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => buildWithEntry(`export const value = ${i};`)));
    expect(results.map(({ errors, contents }) => [errors.length, contents.length])).toEqual(Array(10).fill([0, 1]));
  });

  it("starts again for a build that comes after a stop", async () => {
    for (let round = 0; round < 3; round++) {
      await using result = await buildWithEntry(`export const round = ${round};`);
      expect(result.contents[0].text).toContain(`${round}`);
      await stop();
    }
  });

  it("accepts a stop while it is still starting", async () => {
    const started = engine.start();
    await stop();
    await started;

    await using result = await buildWithEntry("export const recovered = true;");
    expect(result.errors).toEqual([]);
  });

  it("keeps an engine that another caller started after the stop", async () => {
    await engine.start();
    const [first, second] = [stop(), stop()];
    await first;
    const restarted = engine.start();
    await Promise.all([second, restarted]);

    await using result = await buildWithEntry("export const kept = true;");
    expect(result.errors).toEqual([]);
  });

  it("can start after a start that failed", async () => {
    await engine.start();
    // esbuild has one service per process, so a second engine cannot start now.
    const second = new Esbuild();
    await expect(second.start()).rejects.toThrow("more than once");

    await stop();
    await second.start();
    await second[Symbol.asyncDispose]();
  });

  it("does nothing when it is stopped before it started", async () => {
    await expect(stop()).resolves.toBeUndefined();
  });
});
