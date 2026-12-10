import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { initSignerSync, WalletKey, signTransfer } from "@zkorp/spq-wallet-core/signer";
import { createHandler, txSummary, Buckets, type Config } from "./gateway.ts";

initSignerSync({ module: readFileSync(createRequire(import.meta.url).resolve("@zkorp/spq-wallet-core/signer.wasm")) });
const faucetKey = WalletKey.funded(1n, 255, "SLH-BLAKE2s-128s");
const userKey = WalletKey.fromSeed("SLH-BLAKE2s-128s", "0x" + "42".repeat(48));
const to = "0x" + "11".repeat(32);
const signed = (key: WalletKey, amount: string) =>
  signTransfer(key, { nonce: 0, price: "10", priority: "1", transfers: [{ recipient: to, amount }] }).raw;

async function start(over: Partial<Config> = {}) {
  const upstream: Array<{ url: string; body: string }> = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    upstream.push({ url: String(url), body: String(init?.body ?? "") });
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "ok" }), { status: 200 });
  }) as typeof fetch;
  let clock = 0;
  const cfg: Config = {
    nodeUrl: "http://node/v0",
    indexerUrl: "http://indexer",
    maxBodyBytes: 32768,
    maxBatch: 10,
    rate: { perSec: 10, burst: 40 },
    submit: { perMin: 6, burst: 3 },
    faucet: { perHour: 6, maxAmount: 1_000_000_000n },
    fundedAccounts: new Set([faucetKey.address]),
    allowOrigin: "*",
    ...over,
  };
  const server: Server = createServer(createHandler(cfg, fetchImpl, () => clock));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const rpc = (body: unknown, ip = "1.1.1.1", headers: Record<string, string> = {}) =>
    fetch(`${base}/v0`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": ip, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  return { base, rpc, upstream, tick: (ms: number) => (clock += ms), close: () => server.close() };
}
const call = (method: string, params?: object, id = 1) => ({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) });

test("txSummary reads the sender and the amounts of a real signed transaction", () => {
  const raw = signTransfer(faucetKey, {
    nonce: 7, price: "10", priority: "1",
    transfers: [{ recipient: to, amount: "1000" }, { recipient: "0x" + "22".repeat(32), amount: (1n << 100n).toString() }],
  }).raw;
  const s = txSummary(raw)!;
  assert.equal(s.sender, faucetKey.address);
  assert.equal(s.transfers, 2);
  assert.equal(s.total, 1000n + (1n << 100n));
  assert.equal(txSummary("0xdeadbeef"), null);
});

test("only the six methods pass, and only POST /v0", async () => {
  const g = await start();
  assert.equal((await g.rpc(call("spq_getTip"))).status, 200);
  const bad = await g.rpc(call("admin_stop"));
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, -32601);
  assert.equal((await fetch(`${g.base}/v0`)).status, 405);
  assert.equal((await fetch(`${g.base}/metrics`)).status, 404);
  assert.equal((await fetch(`${g.base}/health`)).status, 200);
  assert.equal(g.upstream.length, 1);
  g.close();
});

test("batches, body size, content type and malformed requests are bounded", async () => {
  const g = await start();
  assert.equal((await g.rpc(Array.from({ length: 11 }, (_, i) => call("spq_getTip", undefined, i)))).status, 400);
  assert.equal((await g.rpc(Array.from({ length: 10 }, (_, i) => call("spq_getTip", undefined, i)))).status, 200);
  assert.equal((await g.rpc([])).status, 400);
  assert.equal((await g.rpc("x".repeat(40_000))).status, 413);
  assert.equal((await g.rpc("{not json")).status, 400);
  assert.equal((await g.rpc(call("spq_getAccount", ["0x"] as unknown as object))).status, 400);
  assert.equal((await g.rpc(call("spq_getTip"), "1.1.1.1", { "content-type": "text/plain" })).status, 415);
  g.close();
});

test("requests are rate limited per client IP", async () => {
  const g = await start({ rate: { perSec: 1, burst: 3 } });
  for (let i = 0; i < 3; i++) assert.equal((await g.rpc(call("spq_getTip"), "2.2.2.2")).status, 200);
  assert.equal((await g.rpc(call("spq_getTip"), "2.2.2.2")).status, 429);
  assert.equal((await g.rpc(call("spq_getTip"), "3.3.3.3")).status, 200);
  g.tick(1000);
  assert.equal((await g.rpc(call("spq_getTip"), "2.2.2.2")).status, 200);
  g.close();
});

test("submissions are limited more strictly than reads", async () => {
  const g = await start();
  const tx = signed(userKey, "5");
  for (let i = 0; i < 3; i++) assert.equal((await g.rpc(call("spq_submitTransaction", { transaction: tx }), "4.4.4.4")).status, 200);
  assert.equal((await g.rpc(call("spq_submitTransaction", { transaction: tx }), "4.4.4.4")).status, 429);
  assert.equal((await g.rpc(call("spq_getTip"), "4.4.4.4")).status, 200);
  g.close();
});

test("faucet transactions are capped in amount and rate", async () => {
  const g = await start();
  const big = await g.rpc(call("spq_submitTransaction", { transaction: signed(faucetKey, "1000000001") }), "5.5.5.5");
  assert.equal(big.status, 403);
  assert.equal((await g.rpc(call("spq_submitTransaction", { transaction: signed(faucetKey, "1000000000") }), "5.5.5.5")).status, 200);
  assert.equal((await g.rpc(call("spq_submitTransaction", { transaction: signed(faucetKey, "1") }), "5.5.5.5")).status, 429);
  g.tick(600_000); // 6 per hour
  assert.equal((await g.rpc(call("spq_submitTransaction", { transaction: signed(faucetKey, "1") }), "5.5.5.5")).status, 200);
  g.close();
});

test("only listed indexer routes are forwarded, GET only", async () => {
  const g = await start();
  const addr = "0x" + "ab".repeat(32);
  assert.equal((await fetch(`${g.base}/api/account/${addr}?limit=20`)).status, 200);
  assert.equal(g.upstream.at(-1)!.url, `http://indexer/api/account/${addr}?limit=20`);
  assert.equal((await fetch(`${g.base}/api/account/${addr}?evil=1`)).status, 400);
  assert.equal((await fetch(`${g.base}/api/account/../../etc`)).status, 404);
  assert.equal((await fetch(`${g.base}/api/admin`)).status, 404);
  assert.equal((await fetch(`${g.base}/api/status`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 404);
  g.close();
});

test("buckets stay bounded in memory", () => {
  let t = 0;
  const b = new Buckets(1, 1 / 1000, () => t, 3);
  for (const k of ["a", "b", "c"]) assert.ok(b.take(k));
  assert.equal(b.take("d"), false); // full of active clients: shed
  t += 5000; // all refilled: swept on the next new key
  assert.ok(b.take("d"));
});
