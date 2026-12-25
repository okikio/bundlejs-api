import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { tarball } from "./tarball.ts";

export interface ReleaseType {
  readonly peers?: Record<string, string>;
  /** Source of `index.js`. */
  readonly source?: string;
}

/** An npm registry and CDN in memory. `down` lists packages that answer with an error. */
export function registry(packages: Record<string, Record<string, ReleaseType>>, { down = [] as string[] } = {}) {
  const requests: string[] = [];
  const answer = async (input: RequestInfo | URL): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input);
    requests.push(url.href);
    const [name, version, file] = url.hostname === "unpkg.com"
      ? /^\/([^@/]+)@([^/]+)\/?(.*)$/u.exec(url.pathname)!.slice(1)
      : url.pathname.slice(1).split("/");
    if (down.includes(name!)) return new Response("down", { status: 503 });

    const releases = packages[name!];
    if (!releases) return new Response("no", { status: 404 });
    if (!version) {
      return Response.json({ versions: releases, "dist-tags": { latest: Object.keys(releases).at(-1) } });
    }
    if (version === "-") {
      const [found, { source = "", peers }] = Object.entries(releases).find(([found]) => file!.endsWith(`-${found}.tgz`))!;
      return new Response(await tarball({ "package.json": JSON.stringify({ name, version: found, type: "module", main: "index.js", peerDependencies: peers }), "index.js": source }));
    }
    const release = releases[version];
    if (!release) return new Response("no", { status: 404 });
    if (url.hostname === "unpkg.com" && file === "index.js") {
      return new Response(release.source, { headers: { "content-type": "text/javascript" } });
    }
    if (file && file !== "package.json") return new Response("no", { status: 404 });
    return Response.json({ name, version, type: "module", main: "index.js", peerDependencies: release.peers, dist: { unpackedSize: 100 } });
  };
  return { requests, cache: new FetchCache({ fetch: answer }) };
}
