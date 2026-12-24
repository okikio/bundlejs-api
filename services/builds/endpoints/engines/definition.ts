import * as gateway from "@okikio/server/gateway";
import * as service from "@okikio/server/service";
import { List } from "./list.definition.ts";

export const Definition = service.define({ id: "engines", path: "/v1/engines", endpoints: [List] });

/** The same origin as the builds, because the process that builds knows its engines. */
export const Mount = gateway.mount(Definition, { origin: "https://builds.internal" });

export { Engines, List } from "./list.definition.ts";
