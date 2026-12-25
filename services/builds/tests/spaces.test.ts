/** Two teams on one server, each with a package that the other must never see. The service, engines and tarballs are real. */
import { afterAll, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { createEngines, Esbuild } from "@bundle/core";
import { createCompilers } from "@bundle/core/compilers";
import { inWorker } from "@bundle/core/compilers/worker";
import { readNpmrc } from "@bundle/tenants/registries";
import { createSpaces } from "@bundle/tenants/spaces";
import { MemoryBuilds } from "@bundle/builds/resources/memory";
import { openSpace } from "@bundle/builds/resources/space";
import { tarball } from "./fixtures/tarball.ts";

/** Each team has `@team/secret` in its own registry, which sends the file from another server. */
const requests: string[] = [];
const send = (async (request: Request) => {
  const { hostname, pathname } = new URL(request.url);
  const token = request.headers.get("authorization");
  requests.push(`${hostname}${decodeURIComponent(pathname)} ${token ?? "-"}`);
  const [, team] = /^npm\.(one|two)\.com$/u.exec(hostname) ?? [];
  if (team) {
    if (token !== `Bearer token-${team}`) return new Response("Who are you?", { status: 401 });
    if (pathname.endsWith(".tgz")) return new Response(null, { status: 302, headers: { location: `https://files.${team}.com/secret.tgz` } });
    return Response.json({ name: "@team/secret", "dist-tags": { latest: "1.0.0" }, versions: { "1.0.0": { name: "@team/secret", version: "1.0.0", main: "index.js", dependencies: { plain: "^1.0.0" }, dist: { tarball: `https://npm.${team}.com/@team/secret/-/secret-1.0.0.tgz` } } } });
  }
  const [, owner] = /^files\.(one|two)\.com$/u.exec(hostname) ?? [];
  if (owner) return new Response(await tarball({ "package.json": `{"name":"@team/secret","version":"1.0.0","main":"index.js","dependencies":{"plain":"^1.0.0"}}`, "index.js": `import { shared } from "plain"; export const secret = "the secret of ${owner}, " + shared;` }));
  // A public package that the private one needs
  const manifest = { name: "plain", version: "1.2.0", main: "index.js" };
  if (hostname === "registry.npmjs.org" && pathname === "/plain") return Response.json({ ...manifest, "dist-tags": { latest: "1.2.0" }, versions: { "1.2.0": manifest } });
  if (hostname === "registry.npmjs.org" && pathname === "/plain/1.2.0") return Response.json(manifest);
  if (hostname === "unpkg.com" && pathname === "/plain@1.2.0/index.js") return new Response(`export const shared = "a public part";`, { headers: { "content-type": "text/javascript" } });
  return new Response("no", { status: 404 });
}) as typeof fetch;

describe("tenants", () => {
  const engine = new Esbuild();
  const engines = createEngines([engine]);
  const compilers = createCompilers({ engine, starter: inWorker() });
  const npmrcs: Record<string, string> = Object.fromEntries(["one", "two"].map((team) => [team, `@team:registry=https://npm.${team}.com/\n//npm.${team}.com/:_authToken=token-${team}`]));
  const spaces = createSpaces({
    open: (tenant) => openSpace({ engines, compilers, send, wait: 30_000 }, {
      tenant,
      registries: npmrcs[tenant] === undefined ? undefined : readNpmrc(npmrcs[tenant]),
      builds: (execute) => new MemoryBuilds(execute),
      own: { engine, starter: inWorker() },
    }),
  });
  afterAll(async () => {
    await spaces[Symbol.asyncDispose]();
    await engines[Symbol.asyncDispose]();
    await engine[Symbol.asyncDispose]();
  });

  const get = (tenant: string, path: string) => spaces.use(tenant, (space) => space.fetch(new Request(`https://builds.internal${path}`)));
  const start = (tenant: string) => get(tenant, "/v1/builds?q=@team/secret&engine=esbuild");

  it("the same request gives each team its own package", async () => {
    for (const team of ["one", "two"]) {
      const build = await (await start(team)).json();
      expect(build.packages).toEqual(["@team/secret@1.0.0"]);
      const code = await (await get(team, build.links.output)).text();
      expect(code).toContain(`the secret of ${team}`);
      expect(code).toContain("a public part");
    }
  });

  it("nobody else can read a build, and the reply does not say that it exists", async () => {
    const { id, links } = await (await start("one")).json();
    for (const path of Object.values(links) as string[]) {
      for (const other of ["two", "public"]) {
        const reply = await get(other, path);
        expect([path, other, reply.status]).toEqual([path, other, 404]);
      }
    }
    expect((await (await start("two")).json()).id).not.toBe(id);
  });

  it("a team without the registry cannot build the package, also after another team downloaded it", async () => {
    await start("one");
    expect((await start("public")).status).toBe(404);
  });

  it("the token goes to its registry only, and is in no reply", async () => {
    requests.length = 0;
    await spaces.close("one");
    const reply = await start("one");
    const { links } = await reply.clone().json();
    const all = [await reply.text(), ...await Promise.all((Object.values(links) as string[]).map(async (path) => await (await get("one", path)).text()))].join("\n");
    expect(all).not.toContain("token-one");
    expect(requests.length).toBeGreaterThan(1);
    for (const request of requests.filter((request) => request.includes("token-"))) expect(request).toMatch(/^npm\.one\.com\/.* Bearer token-one$/u);
  });

  it("the name of a private package is asked nowhere else", () => {
    // Somebody could publish the same name in public, and wait for a build that takes it
    expect(requests.filter((request) => request.includes("@team/secret") && !request.startsWith("npm.one.com"))).toEqual([]);
  });

  it("and also not when the request asks for a CDN", async () => {
    requests.length = 0;
    for (const cdn of ["unpkg", "esm.sh", "jsdelivr", "skypack", "npm"]) await get("two", `/v1/builds?q=@team/secret&engine=esbuild&cdn=${cdn}`);
    expect(requests.filter((request) => request.includes("@team/secret") && !request.startsWith("npm.two.com"))).toEqual([]);
  });

  it("a build of a team can use the compilers of bundlejs and its own", async () => {
    const body = { files: { "/index.tsx": `import value from "./a.word"; export default value;`, "/a.word": "hello", "/up.ts": "export default ({ code }) => ({ code: `export default ${JSON.stringify(code.toUpperCase())}` });" }, options: { engine: "esbuild", compilers: [{ files: "**/*.word", use: "/up.ts", loader: "js" }] } };
    const post = new Request("https://builds.internal/v1/builds", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const { links } = await (await spaces.use("one", (space) => space.fetch(post))).json();
    expect(await (await get("one", links.output)).text()).toContain("HELLO");
  });
});
