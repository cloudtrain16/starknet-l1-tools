import { NextResponse, type NextRequest } from "next/server";
import { Buckets, clientKey } from "@zkorp/spq-client/ratelimit";

// Every page renders per request and calls the node and the indexer: one client may not take more
// than a human's share. Keyed like the gateway (IPv6 by /64), on the address Cloudflare reports.
const RATE_PER_SEC = Number(process.env.EXPLORER_RATE_PER_SEC ?? 2);
const pages = new Buckets(Number(process.env.EXPLORER_RATE_BURST ?? 20), RATE_PER_SEC / 1000);

/**
 * A strict CSP with a fresh nonce per request: only Next's own scripts run, nothing third-party,
 * no inline script without the nonce. Every page is rendered per request already (force-dynamic).
 */
export function proxy(request: NextRequest) {
  const client = clientKey(request.headers.get("cf-connecting-ip") ?? "local");
  if (!pages.take(client)) {
    return new NextResponse("Too many requests, slow down.\n", {
      status: 429,
      headers: { "retry-after": "5", "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("content-security-policy", csp);
  return response;
}

export const config = {
  matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico).*)", missing: [{ type: "header", key: "next-router-prefetch" }] }],
};
