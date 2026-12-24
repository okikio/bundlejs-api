/**
 * Read a package straight from its tarball, without a CDN.
 *
 * ```text
 * GET /v1/packages/:name/:version              inspect  manifest and file list
 * GET /v1/packages/:name/:version/files/:path  file     one file
 * ```
 *
 * A name or path with a slash is one encoded segment (`@scope%2Fname`), as in the npm registry.
 */
import * as gateway from "@okikio/server/gateway";
import * as service from "@okikio/server/service";
import { Download } from "./file.definition.ts";
import { Inspect } from "./inspect.definition.ts";

export const Definition = service.define({ id: "packages", path: "/v1/packages", endpoints: [Inspect, Download] });
export const Mount = gateway.mount(Definition, { origin: "https://packages.internal" });

export { Download, File, FileNotFound } from "./file.definition.ts";
export { PackageTooLarge } from "./contracts.ts";
export { Inspect, Package, PackageSchema } from "./inspect.definition.ts";
