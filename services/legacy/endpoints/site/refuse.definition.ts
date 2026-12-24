import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";

/** Without these, a crawler that asks for `/robots.txt` starts a build. */
export const No = response.ok(schema.object({ message: schema.literal("no") }), {
  id: "legacy.no",
  description: "The API has no such file.",
});
const no = { responses: [No], internal: true } as const;

export const Worker = endpoint.get({ id: "legacy.service-worker", path: "/sw.js", ...no });
export const Robots = endpoint.get({ id: "legacy.robots", path: "/robots.txt", ...no });
export const Llms = endpoint.get({ id: "legacy.llms", path: "/llms.txt", ...no });
