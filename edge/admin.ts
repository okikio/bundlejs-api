import { isAdmin } from "@bundle/api/admin";
import { headers } from "./constants.ts";

/** Return the response for a request that may not use an administrator route, or nothing when it may. */
export async function deny(request: Request, token: string | undefined): Promise<Response | undefined> {
  if (await isAdmin(request, token)) return;

  return new Response(JSON.stringify({ type: "about:blank", title: "Unauthorized", status: 401, detail: "Send the administrator token as `Authorization: Bearer <token>`." }), {
    status: 401,
    headers: [
      ...headers,
      ["Cache-Control", "no-store"],
      ["Content-Type", "application/problem+json"],
      ["WWW-Authenticate", `Bearer realm="bundlejs"`],
    ],
  });
}
