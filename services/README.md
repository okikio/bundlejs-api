# Services

The API is a set of small services behind one gateway. A client sees one address.

```text
                  ┌─ /v1/builds, /v1/engines ─► builds     bundle and measure
client ─► gateway ┼─ /v1/packages ────────────► packages   read npm and JSR tarballs
                  ├─ /v1/badge ───────────────► badges     draw a size
                  └─ everything else ─────────► legacy     every URL from before /v1
```

## Layout of a service

```text
builds/
  service.definitions.ts              every route of the service
  endpoints/
    endpoint.definitions.ts           the families, for clients and the gateway
    endpoint.handlers.ts              the families, for a host
    builds/                           one family
      contracts.ts                    shapes and problems that operations share
      definition.ts                   routes, gateway mount and limits
      handler.ts                      connects the operations to what they borrow
      inspect.definition.ts           one operation: input, replies, problems
      inspect.handler.ts              what it does
  resources/                          stores and engines that a host opens
  tests/endpoints/builds/inspect.test.ts
```

| To | Open |
|---|---|
| Add an operation | `<name>.definition.ts` and `<name>.handler.ts`, then register both in the family |
| Change a header, limit or mount | `definition.ts` of the family |
| See which service owns a URL | `gateway/product.ts` |
| Read the OpenAPI document | `GET /openapi.json`. It is made from the definitions, and git has no copy. |

**Rules**

- An import starts nothing. The host opens engines and stores, passes them in and closes them.
- `/v1` services never import from `legacy`. To retire the old API, delete that folder and its mount.
- An unknown old path builds like `/`. An unknown path below `/v1` is `404`.

`legacy` has definitions but no handlers yet. No host uses these services yet: the live API still runs from `edge/` and `cloudflare/`.

Run the tests with `deno test -A services tests`. Only the two `live.test.ts` files need the network.
