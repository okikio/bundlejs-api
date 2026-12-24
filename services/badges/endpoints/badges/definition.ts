/** The size of a build as an image, for a README. */
import * as gateway from "@okikio/server/gateway";
import * as service from "@okikio/server/service";
import { Draw } from "./draw.definition.ts";

export const Definition = service.define({ id: "badges", path: "/v1/badge", endpoints: [Draw] });
export const Mount = gateway.mount(Definition, { origin: "https://badges.internal" });

export { Badge, Draw, QuerySchema } from "./draw.definition.ts";
