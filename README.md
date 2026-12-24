# bundlejs-api

Bundle npm and JSR packages, and see what they cost.

## Start

[mise](https://mise.jdx.dev) installs Deno, Node and pnpm in the versions of `mise.lock`, and has every command:

```sh
mise trust && mise install
mise run prepare   # install the dependencies
mise run test      # tests that need no network
mise run dev       # the API on this computer
```

| Command | Job |
|---|---|
| `mise run check` | Check the types |
| `mise run test --suite scenarios --engine rolldown` | How packages resolve, on one engine. Needs the network. |
| `mise run test core/tests/24-css.test.ts` | One file or folder |
| `mise run test --suite live` | Real packages from every source |
| `mise run test --suite workers` | Tests in workerd, the runtime of Cloudflare |
| `mise run build` | Build the Worker, and check its size |
| `mise run deploy --preview` | Upload a version without traffic |

`mise tasks` lists all of them, and `mise run <task> --help` shows the options.

## Where things are

| Folder | Content |
|---|---|
| `core/` | The bundler: plugins, esbuild and rolldown |
| `services/` | The new API, `/v1`. Start with [its README](services/README.md). |
| `edge/`, `cloudflare/` | The live API on Deno and on Cloudflare |
| `compress/`, `utils/` | Compression, and helpers |
| `docs/` | How `core` resolves packages |
