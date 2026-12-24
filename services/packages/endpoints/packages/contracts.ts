import * as schema from "@okikio/schema";

export const address = {
  name: schema.string({ minLength: 1, maxLength: 214 }),
  /** Exact version, range or tag. */
  version: schema.string({ minLength: 1, maxLength: 100 }),
};
export const BytesSchema = schema.number({ integer: true, minimum: 0 });
