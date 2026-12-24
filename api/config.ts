import * as env from "@okikio/env";
import * as schema from "@okikio/schema";

/** Settings that each host reads from its environment and passes to {@link createApi}. */
export const Config = env.define({
  ADMIN_TOKEN: env.secret(schema.optional(schema.string({ minLength: 16 })), {
    description: "Token for administrator routes. Without it, these routes refuse every request.",
  }),
  BUILD_WAIT_MS: env.variable(schema.defaults(schema.coerce.number({ integer: true, minimum: 0, maximum: 60_000 }), () => 10_000), {
    description: "How long a request waits for its build before it gets a progress URL, in milliseconds.",
  }),
});
export type ConfigType = Awaited<ReturnType<typeof Config.parse>>;
