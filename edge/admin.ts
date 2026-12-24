import { timingSafeEqual } from "@std/crypto/timing-safe-equal";
import { headers } from "./constants.ts";

/**
 * Check that a request may use an administrator route.
 *
 * Returns the response to send when it may not. The caller sends the token as
 * `Authorization: Bearer <token>`. A token in the URL would end up in logs and
 * browser history, so the URL is not read.
 *
 * Without a configured token nobody has access. A deployment that lost its
 * secret must not open the route to everyone.
 */
export async function deny(request: Request, token: string | undefined): Promise<Response | undefined> {
  const sent = /^Bearer (.+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (token && sent && await isEqual(sent, token)) return;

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

/** Compare in constant time. Hashes have the same length, so the length of the token stays secret too. */
async function isEqual(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([a, b].map((text) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
  return timingSafeEqual(left, right);
}
