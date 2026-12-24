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

A build that ends within 10 seconds returns `200` with its size. A longer one returns `202`, with a progress URL in `Location`. `links.output` is the bundled file.

`openapi.json` lists every route, value and error.

## Parts

| Path | Job |
|---|---|
| `contract/` | Schemas, routes and errors. Importing them starts nothing, so a client can use them alone. |
| `builds/builds.ts` | `Builds`, the only interface that a platform implements |
| `builds/plan.ts` | Turns a request into one exact build with an ID |
| `builds/run.ts` | Runs a plan on an engine |
| `mod.ts` | Connects the contract to a host |

## Change it

- **Add a route:** describe it in `contract/service.ts`. The compiler then fails until `mod.ts` has a handler.
- **After a change of the contract:** run `deno task -f @bundle/api openapi` and review the diff of `openapi.json`. A removed field, a new required field or a new default breaks clients, so it needs `/v2`.
- **When the same plan starts to give another output:** raise `REVISION` in `builds/plan.ts`. Without it, clients get the old saved builds.
