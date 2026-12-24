import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { validate } from "@okikio/schema";
import { SpecifierSchema } from "../../../endpoints/builds/create.definition.ts";

describe("specifiers", () => {
  // Section 6 of the behavior document
  for (const specifier of [
    "react", "react@19", "react@^18.2.0", "react@>=18", "react-dom@19/client", "@tanstack/react-query@5/build/modern",
    "date-fns@4.1.0/addDays", "lodash@4.17.21+build", "jsr:@std/bytes@1", "jsr.registry:@std/bytes", "npm:clsx", "npm.registry:clsx@2",
    "unpkg:clsx@2.1.1", "esm:clsx", "esm.sh:react@19/jsx-runtime", "esm.run:clsx", "jsdelivr:clsx", "skypack:clsx",
    "github:lukeed/clsx/master/src/index.js", "jsdelivr.gh:lukeed/clsx@v2.1.1/src/index.js", "deno:std@0.224.0/bytes/concat.ts",
    "https://esm.sh/react@19?dev&target=es2022", "https://cdn.jsdelivr.net/npm/clsx@2.1.1/+esm", "https://pkg.pr.new/@tanstack/react-query@7988",
    "https://registry.npmjs.org/clsx/-/clsx-2.1.1.tgz", "https://raw.githubusercontent.com/lukeed/clsx/master/src/index.js",
    "https://cdn.example.com:8443/lib/a.js", "https://example.com",
  ]) it(`accepts ${specifier}`, async () => expect((await validate(SpecifierSchema, specifier)).issues).toBe(undefined));

  for (const specifier of [
    "", "../secret", "/etc/passwd", "file:///etc/passwd", "react\"; import \"x", "http://example.com/a.js", "github:../x",
    // Addresses inside the network of a server
    "https://localhost/a.js", "https://127.0.0.1/a.js", "https://2130706433/a.js", "https://[::1]/a.js", "https://10.0.0.1:80/a.js",
    "https://metadata.google.internal/a.js", "https://printer.local/a.js", "https://metadata.internal:80/a.js", "https://nas.lan",
    "https://user:pass@example.com/a.js", "https://example.com@127.0.0.1/a.js",
  ]) it(`refuses ${specifier || "nothing"}`, async () => expect((await validate(SpecifierSchema, specifier)).issues).toBeDefined());
});
