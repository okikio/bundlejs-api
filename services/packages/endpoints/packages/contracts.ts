import * as problem from "@okikio/http/problem";
import * as schema from "@okikio/schema";
import { PackageNotFound, RegistryUnavailable, type } from "@bundle/builds/endpoints/builds";

export const address = {
  /** `react`, `@scope/name`, or `jsr:@std/bytes`. */
  name: schema.string({ pattern: /^(jsr:)?(@[\w~-][\w.~-]*\/)?[\w~-][\w.~-]*$/u, maxLength: 214 }),
  /** Exact version, range or tag. */
  version: schema.string({ pattern: /^[\w.^~<>=*|+ -]+$/u, maxLength: 100 }),
};
export const BytesSchema = schema.number({ integer: true, minimum: 0 });

export const PackageTooLarge = problem.define({
  id: "package.too-large",
  type: type("package-too-large"),
  status: 422,
  title: "Package too large",
  description: "The package is too large to unpack here. Download it from the registry.",
  extensions: { schema: schema.object({ package: schema.string() }) },
});

/** How opening a package can fail. */
export const problems = [PackageNotFound, PackageTooLarge, RegistryUnavailable] as const;
