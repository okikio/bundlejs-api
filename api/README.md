# bundlejs API, version 1

This package describes and runs `/v1`. It uses web standards only, so it runs on any host with `fetch`.

```ts
import { Esbuild } from "@bundle/core";
import { ambient } from "@okikio/env";
import { Config, createApi } from "@bundle/api";
import { MemoryBuilds } from "@bundle/api/builds/memory";
import { run } from "@bundle/api/builds/run";

const engine = new Esbuild();
await using api = createApi({
  engine,
  builds: new MemoryBuilds((plan) => run(plan, { engine })),
  config: await Config.parse(ambient),
});
Deno.serve((request) => api.fetch(request));
```

## Use it

```sh
curl https://deno.bundlejs.com/v1/bundle?q=react
curl https://deno.bundlejs.com/v1/builds --json '{ "packages": [{ "name": "lodash-es", "exports": ["debounce"] }] }'
```

A build that ends within 10 seconds returns `200` with its size. A longer one returns `202`, with a progress URL in `Location`. `links.output` is the bundled file, and `links.modules` lists what makes it large.

A badge for a README:

```md
![Size](https://deno.bundlejs.com/v1/badge?q=react)
```

`openapi.json` lists every route, value and error.

## Move from the old URLs

The old URLs keep working. New features only come to `/v1`.

| Old | New |
|---|---|
| `/?q=react` | `/v1/bundle?q=react` |
| `/?q=react&treeshake=[{ useState }]` | `/v1/bundle?q=react&exports=useState` |
| `/?q=react&config={"esbuild":{"format":"cjs"}}` | `/v1/bundle?q=react&format=cjs` |
| `/?text=...` or `/?share=...` | `POST /v1/builds` with `source` |
| `/?badge&q=react` | `/v1/badge?q=react` |
| `/?badge=minified&q=react` | `/v1/badge?q=react&size=raw` |
| `/?file&q=react` | `links.output` of the build |
| `/?analysis&q=react` or `/?metafile&q=react` | `links.modules` of the build |
| `/?warnings&q=react` | `warnings` of the build |

`/v1` has no replacement for `polyfill`, `sourcemap`, `badge-style`, `badge-raster` or another `cdn` yet.

JSX and TypeScript always work in `source`, so `tsx` is not necessary.

Sizes in `/v1` are numbers in bytes, not text. Errors are `application/problem+json`.

## Parts

| Path | Job |
|---|---|
| `contract/` | Schemas, routes and errors. Importing them starts nothing, so a client can use them alone. |
| `builds/builds.ts` | `Builds`, the only interface that a platform implements |
| `builds/plan.ts` | Turns a request into one exact build with an ID |
| `builds/modules.ts` | Reads the size of each module from the metafile |
| `badge.ts` | Draws the badge |
| `builds/run.ts` | Runs a plan on an engine |
| `mod.ts` | Connects the contract to a host |

## Change it

- **Add a route:** describe it in `contract/service.ts`. The compiler then fails until `mod.ts` has a handler.
- **After a change of the contract:** run `deno task -f @bundle/api openapi` and review the diff of `openapi.json`. A removed field, a new required field or a new default breaks clients, so it needs `/v2`.
- **When the same plan starts to give another output:** raise `REVISION` in `builds/plan.ts`. Without it, clients get the old saved builds.
