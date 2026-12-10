/**
 * The only public entry to the node and the indexer. Behind cloudflared, on the internal network.
 *
 * - POST /v0: JSON-RPC to the node, the six spq_* methods only, a bounded body and batch,
 *   rate limited per client IP, spq_submitTransaction more strictly, and transactions sent from
 *   the devnet's funded (public-key) accounts capped as a faucet.
 * - GET /api/...: a fixed list of read-only indexer routes, for the wallet's history.
 * Anything else is 404. The node's other ports (P2P, metrics) are never reachable from here.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

export const METHODS = new Set([
  "spq_getNetwork",
  "spq_getTip",
  "spq_getAccount",
  "spq_getBlock",
  "spq_getTransactionStatus",
  "spq_submitTransaction",
]);

export interface Config {
  nodeUrl: string;
  indexerUrl: string;
  /** Largest request body: one ~8 KB transaction is ~16 KB of hex. */
  maxBodyBytes: number;
  maxBatch: number;
  /** Requests per client per second (sustained) and burst. */
  rate: { perSec: number; burst: number };
  /** Submissions per client per minute (sustained) and burst. */
  submit: { perMin: number; burst: number };
  /** Faucet: transactions from funded accounts, per client per hour, and the most one may move. */
  faucet: { perHour: number; maxAmount: bigint };
  /** Addresses of the devnet's funded accounts (their keys are public by design). */
  fundedAccounts: Set<string>;
  allowOrigin: string;
}

/** Token buckets keyed by client; idle entries are dropped so memory stays bounded. */
export class Buckets {
  private map = new Map<string, { tokens: number; at: number }>();
  private capacity: number;
  private perMs: number;
  private now: () => number;
  private maxKeys: number;
  constructor(capacity: number, perMs: number, now: () => number = Date.now, maxKeys = 100_000) {
    this.capacity = capacity;
    this.perMs = perMs;
    this.now = now;
    this.maxKeys = maxKeys;
  }
  take(key: string, n = 1): boolean {
    const t = this.now();
    let b = this.map.get(key);
    if (!b) {
      if (this.map.size >= this.maxKeys) this.sweep(t);
      if (this.map.size >= this.maxKeys) return false; // shed load rather than grow without bound
      b = { tokens: this.capacity, at: t };
      this.map.set(key, b);
    }
    b.tokens = Math.min(this.capacity, b.tokens + (t - b.at) * this.perMs);
    b.at = t;
    if (b.tokens < n) return false;
    b.tokens -= n;
    return true;
  }
  private sweep(t: number) {
    for (const [k, b] of this.map) if (b.tokens + (t - b.at) * this.perMs >= this.capacity) this.map.delete(k);
  }
}

/** Sender and total amount of a canonically encoded transaction (ledger_core TxBody layout), or null. */
export function txSummary(hex: string): { sender: string; total: bigint; transfers: number } | null {
  if (!/^0x[0-9a-f]+$/.test(hex) || hex.length % 2) return null;
  const b = Buffer.from(hex.slice(2), "hex");
  // sender 32, nonce u64, price u128, priority u128, transfer count u32 LE, then 48 bytes each.
  if (b.length < 76) return null;
  const n = b.readUInt32LE(72);
  if (n > 16 || b.length < 76 + 48 * n) return null;
  let total = 0n;
  for (let i = 0; i < n; i++) {
    const o = 76 + 48 * i + 32;
    total += b.readBigUInt64LE(o) + (b.readBigUInt64LE(o + 8) << 64n);
  }
  return { sender: "0x" + b.subarray(0, 32).toString("hex"), total, transfers: n };
}

const INDEXER_ROUTE = /^\/api\/(status|blocks|reorgs|search|block\/(\d{1,12}|0x[0-9a-f]{64})|tx\/0x[0-9a-f]{64}|account\/0x[0-9a-f]{64})$/;
const INDEXER_QUERY = new Set(["limit", "before", "q"]);

export function createHandler(cfg: Config, fetchImpl: typeof fetch = fetch, now: () => number = Date.now) {
  const general = new Buckets(cfg.rate.burst, cfg.rate.perSec / 1000, now);
  const submits = new Buckets(cfg.submit.burst, cfg.submit.perMin / 60_000, now);
  const faucet = new Buckets(1, cfg.faucet.perHour / 3_600_000, now);

  return async function handle(req: IncomingMessage, res: ServerResponse) {
    // cloudflared sets CF-Connecting-IP; nothing else can reach this port (internal network only).
    const client = String(req.headers["cf-connecting-ip"] ?? req.socket.remoteAddress ?? "?");
    const url = new URL(req.url ?? "/", "http://gateway");
    const send = (status: number, body: unknown, extra: Record<string, string> = {}) => {
      res.writeHead(status, {
        "content-type": "application/json",
        "access-control-allow-origin": cfg.allowOrigin,
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
        ...extra,
      });
      res.end(typeof body === "string" ? body : JSON.stringify(body));
    };
    const rpcError = (status: number, code: number, message: string, id: unknown = null) =>
      send(status, { jsonrpc: "2.0", id, error: { code, message } });

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": cfg.allowOrigin,
        "access-control-allow-methods": "POST, GET",
        "access-control-allow-headers": "content-type",
        "access-control-max-age": "600",
      });
      return res.end();
    }
    if (url.pathname === "/health" && req.method === "GET") return send(200, { status: "ok" });
    if (!general.take(client)) return rpcError(429, -32005, "rate limited", null);

    if (req.method === "GET" && INDEXER_ROUTE.test(url.pathname)) {
      for (const k of url.searchParams.keys()) if (!INDEXER_QUERY.has(k)) return send(400, { error: "bad query" });
      if ((url.searchParams.get("q") ?? "").length > 80) return send(400, { error: "bad query" });
      try {
        const r = await fetchImpl(`${cfg.indexerUrl}${url.pathname}${url.search}`, { signal: AbortSignal.timeout(10_000) });
        return send(r.status, await r.text());
      } catch {
        return send(502, { error: "indexer unavailable" });
      }
    }
    if (url.pathname !== "/v0") return send(404, { error: "not found" });
    if (req.method !== "POST") return send(405, { error: "POST only" }, { allow: "POST" });
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return rpcError(415, -32600, "content-type must be application/json");
    const declared = Number(req.headers["content-length"] ?? NaN);
    if (declared > cfg.maxBodyBytes) return rpcError(413, -32600, "body too large");

    let body: string;
    try {
      body = await readBody(req, cfg.maxBodyBytes);
    } catch {
      return rpcError(413, -32600, "body too large");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      return rpcError(400, -32700, "parse error");
    }
    const calls = Array.isArray(parsed) ? parsed : [parsed];
    if (calls.length === 0 || calls.length > cfg.maxBatch) return rpcError(400, -32600, `batch must hold 1 to ${cfg.maxBatch} calls`);
    for (const c of calls) {
      const call = c as Record<string, unknown>;
      if (typeof call !== "object" || call === null || call.jsonrpc !== "2.0") return rpcError(400, -32600, "invalid request");
      if (typeof call.method !== "string" || !METHODS.has(call.method)) return rpcError(400, -32601, "method not allowed", call.id ?? null);
      if (call.params !== undefined && (typeof call.params !== "object" || call.params === null || Array.isArray(call.params))) {
        return rpcError(400, -32602, "params must be an object", call.id ?? null);
      }
    }
    const submitted = calls.filter((c) => (c as { method: string }).method === "spq_submitTransaction");
    if (submitted.length && !submits.take(client, submitted.length)) return rpcError(429, -32005, "too many submissions, slow down");
    for (const c of submitted) {
      const tx = (c as { params?: { transaction?: unknown } }).params?.transaction;
      const sum = typeof tx === "string" ? txSummary(tx.toLowerCase()) : null;
      if (sum && cfg.fundedAccounts.has(sum.sender)) {
        if (sum.total > cfg.faucet.maxAmount) return rpcError(403, -32006, `faucet: at most ${cfg.faucet.maxAmount} per transaction`);
        if (!faucet.take(client)) return rpcError(429, -32005, "faucet: one transaction per client per period");
      }
    }
    try {
      const r = await fetchImpl(cfg.nodeUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(15_000),
      });
      return send(r.status, await r.text());
    } catch {
      return rpcError(502, -32603, "node unavailable");
    }
  };
}

function readBody(req: IncomingMessage, max: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        reject(new Error("too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
