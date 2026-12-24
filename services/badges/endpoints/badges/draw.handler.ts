import type { BadgeType } from "./svg.ts";
import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { Mount as Builds } from "@bundle/builds/endpoints/builds";
import { bytes } from "@bundle/utils/fmt";
import { Badge, Draw } from "./draw.definition.ts";
import { svg } from "./svg.ts";

/** What this service borrows from its host. */
export interface Host {
  /** Sends a request to the builds service, in this process or in another Worker. */
  readonly builds: (request: Request) => Response | Promise<Response>;
}

/** Short, because `react` can mean a new version at any time. */
const CACHE = "public, max-age=300";
/** GitHub keeps an image for as long as this header allows, so a state that will change is never kept. */
const NO_CACHE = "no-cache";

/** Only what a badge shows. The builds service can add fields without a change here. */
const strip = { unknownKeys: "strip" } as const;
const SizeSchema = schema.object({ raw: schema.number(), compressed: schema.number(), compression: schema.string() }, strip);
const DoneSchema = schema.object({ size: SizeSchema }, strip);
const ProblemSchema = schema.object({ title: schema.string() }, strip);

export function bind({ builds }: Host) {
  return endpoint.handler(Draw, async ({ input }) => {
    const { label, size, ...link } = input.query;
    const url = new URL(Builds.target.path, Builds.origin);
    for (const [name, value] of Object.entries(link)) if (value !== undefined) url.searchParams.set(name, value);

    const reply = await builds(new Request(url));
    const right = await read(reply, size);
    // Always 200, because a browser and GitHub show a broken image for any other status
    return response.create(Badge, svg({ label, ...right }), {
      headers: { "cache-control": reply.status === 202 || reply.status >= 500 ? NO_CACHE : CACHE },
    });
  });
}

/** Say in a few words how the build ended. */
async function read(reply: Response, size: "compressed" | "raw"): Promise<Omit<BadgeType, "label">> {
  if (reply.status === 202) {
    await reply.body?.cancel();
    return { value: "building", state: "pending" };
  }
  const body = await reply.json().catch(() => undefined);
  if (reply.ok) {
    const build = await schema.parse(DoneSchema, body);
    const value = bytes.format(build.size[size]);
    return { value: size === "raw" ? value : `${value} (${build.size.compression})`, state: "done" };
  }
  const problem = await schema.validate(ProblemSchema, body);
  return {
    value: problem.issues ? "unavailable" : problem.value.title.toLowerCase(),
    state: reply.status >= 500 ? "pending" : "failed",
  };
}
