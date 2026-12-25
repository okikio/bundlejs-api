# Tenants

A tenant is a team or a person. Nothing that belongs to one tenant may reach another.

| File | Job |
| --- | --- |
| `spaces.ts` | Gives each tenant its own service, with its own cache and builds. A handler never holds the data of two tenants, so a forgotten check cannot leak it. |
| `registries.ts` | Reads an `.npmrc`, and sends a token only to the registry that it belongs to |
| `vault.ts` | Encrypts what a tenant saves, such as a token |

```text
request ─► gateway: who is it? ─► spaces.use("team_1") ─► service of team_1 ─► cache of team_1 ─► npm.team-1.com
                                                          (token of team_1, only in memory)
```

## What to know

- **A token never enters a build.** The plan has the address of the registry. The token is in the `fetch` of the space, so no reply, log or saved file can have it.
- **Public packages are downloaded once for each tenant.** That costs some time, and it leaves no cache in common that could be wrong.
- **To remove a registry, close the space and delete its cache.** The files that the token could read stay in the cache until then.
- **The database is not here.** It keeps the sealed text, and the host has the key.
