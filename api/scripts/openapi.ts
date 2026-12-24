import { document } from "../mod.ts";

/** Save the OpenAPI document of `/v1`. Run it with `deno task -f @bundle/api openapi` after a change of the contract. */
await Deno.writeTextFile(new URL("../openapi.json", import.meta.url), JSON.stringify(await document(), null, 2) + "\n");
