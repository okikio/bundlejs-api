import { timingSafeEqual } from "@std/crypto/timing-safe-equal";

/**
 * Check the administrator token of a request.
 *
 * The caller sends `Authorization: Bearer <token>`. A token in the URL would
 * end up in logs and browser history, so the URL is not read. Without a
 * configured token the answer is always no: a host that lost its secret must
 * not open its administrator routes.
 */
export async function isAdmin(request: Request, token: string | undefined): Promise<boolean> {
  const sent = /^Bearer (.+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!token || !sent) return false;

  // Hashes have the same length, so the comparison does not reveal the length of the token.
  const [left, right] = await Promise.all([sent, token].map((text) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
  return timingSafeEqual(left, right);
}
