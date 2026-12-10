import { test } from "node:test";
import assert from "node:assert/strict";
import { SpqClient, RpcError, MAX_BATCH, txGas, feeSplit } from "./index.ts";

function fakeNode(handler: (req: any) => any) {
  const bodies: any[] = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const reqs = JSON.parse(String(init.body));
    bodies.push(reqs);
    // Answers out of order, as JSON-RPC allows.
    const answers = reqs.map(handler).reverse();
    return new Response(JSON.stringify(answers), { status: 200 });
  }) as typeof fetch;
  return { client: new SpqClient("http://node/v0", { fetch: fetchImpl }), bodies };
}

test("batch splits at MAX_BATCH and matches answers by id", async () => {
  const { client, bodies } = fakeNode((r) => ({ jsonrpc: "2.0", id: r.id, result: r.params.block_id }));
  const calls = Array.from({ length: MAX_BATCH + 3 }, (_, i) => ({ method: "spq_getBlock" as const, params: { block_id: i } }));
  const out = await client.batch(calls);
  assert.equal(bodies.length, 2);
  assert.deepEqual(out, calls.map((_, i) => i));
});

test("a node error becomes an RpcError with its name and data", async () => {
  const { client } = fakeNode((r) => ({ jsonrpc: "2.0", id: r.id, error: { code: 20, message: "TIP_MOVED", data: { tip: "x" } } }));
  await assert.rejects(client.account(("0x" + "00".repeat(32)) as `0x${string}`), (e: unknown) => {
    assert.ok(e instanceof RpcError);
    assert.equal(e.codeName, "TIP_MOVED");
    assert.deepEqual(e.data, { tip: "x" });
    return true;
  });
});

test("txGas follows the node's schedule", () => {
  // One transfer to an existing record: 50000 + 2*500 + (80+48)*16.
  assert.equal(txGas({ transfers: [{ recipient: "0x", amount: "1" }], definition: null }), 53_048);
  assert.equal(txGas({ transfers: [{ recipient: "0x", amount: "1" }], definition: null }, 1), 73_048);
});

test("feeSplit caps the priority at price minus base", () => {
  assert.deepEqual(feeSplit(10, "7", "5", "4"), { burned: 40n, priority: 30n });
  assert.deepEqual(feeSplit(10, "20", "5", "4"), { burned: 40n, priority: 50n });
});
