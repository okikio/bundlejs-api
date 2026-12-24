/** Old URLs that skip or delete saved results. */
import * as gateway from "@okikio/server/gateway";
import * as service from "@okikio/server/service";
import { Clear } from "./clear.definition.ts";
import { Refresh } from "./refresh.definition.ts";
import { Remove } from "./remove.definition.ts";
import { Skip } from "./skip.definition.ts";

export const Definition = service.define({ id: "legacy.cache", path: "/", endpoints: [Skip, Refresh, Remove, Clear] });
export const Mount = gateway.mount(Definition, { origin: "https://legacy.internal" });

/** Only this URL reads a token. The gateway removes `Authorization` everywhere else. */
export const TokenPolicy = gateway.policy({
  id: "legacy-administrator-token",
  endpoints: [Clear],
  credentials: gateway.credentials({ requestAuthorization: "preserve" }),
});

export { Administrator, Clear, Unauthorized } from "./clear.definition.ts";
export { Refresh } from "./refresh.definition.ts";
export { Deleted, Remove } from "./remove.definition.ts";
export { Skip } from "./skip.definition.ts";
