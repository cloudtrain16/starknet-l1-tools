import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { openDb, tx } from "./db.ts";
import * as q from "./queries.ts";

const h = (tag: string, n: number) => "0x" + tag + n.toString(16).padStart(64 - tag.length, "0");
const VICTIM = h("aa", 1);

/** `n` canonical blocks, each with one transaction of 16 transfers to VICTIM. */
function fill(db: DatabaseSync, n: number) {
  const block = db.prepare(
    `INSERT INTO blocks (hash, height, parent_hash, timestamp, gas, base_price, reward_address, tx_list_commitment,
      tx_count, burned, priority_fees, canonical, seen_at) VALUES (?, ?, ?, ?, 0, '1', ?, ?, 1, '0', '0', 1, 0)`,
  );
  const txr = db.prepare(
    `INSERT INTO txs (hash, block_hash, position, sender, nonce, price, priority, definition, total_amount, gas, min_gas,
      fee_burned, fee_priority, height) VALUES (?, ?, 0, ?, 0, '1', '1', NULL, '16', 0, 0, NULL, NULL, ?)`,
  );
  const tr = db.prepare("INSERT INTO transfers (tx_hash, block_hash, idx, recipient, amount, height) VALUES (?, ?, ?, ?, '1', ?)");
  tx(db, () => {
    for (let i = 0; i < n; i++) {
      block.run(h("b", i), i, h("b", i - 1), i, h("cc", 0), h("dd", 0));
      txr.run(h("t", i), h("b", i), h("ee", i % 50), i);
      for (let k = 0; k < 16; k++) tr.run(h("t", i), h("b", i), k, VICTIM, i);
    }
  });
}

test("regression: an account's page costs the page, not the account's history", () => {
  const db = openDb(":memory:");
  fill(db, 20_000); // the review's case: 20,000 transactions of 16 transfers to one address
  const t0 = performance.now();
  const r = q.account(db, VICTIM, 1);
  const ms = performance.now() - t0;
  assert.equal(r.history.length, 1);
  assert.equal(r.history[0].height, 19_999);
  assert.equal(r.history[0].amount, "16");
  assert.ok(ms < 100, `account page took ${ms.toFixed(1)} ms`); // was seconds before the fix
  // Both sides walk their index; no sort or grouping over the whole history.
  const plan = (sql: string) =>
    db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(VICTIM, 1e15, 1).map((p) => String(p.detail)).join(" | ");
  const recv = plan(
    `SELECT x.tx_hash FROM transfers x JOIN blocks b ON b.hash = x.block_hash
     WHERE x.recipient = ?1 AND x.height < ?2 AND b.canonical = 1 ORDER BY x.height DESC LIMIT ?3`,
  );
  assert.match(recv, /transfers_recipient_height/);
  assert.doesNotMatch(recv, /TEMP B-TREE/);
  const sent = plan(
    `SELECT t.hash FROM txs t JOIN blocks b ON b.hash = t.block_hash
     WHERE t.sender = ?1 AND t.height < ?2 AND b.canonical = 1 ORDER BY t.height DESC, t.position DESC LIMIT ?3`,
  );
  assert.match(sent, /txs_sender_height/);
  assert.doesNotMatch(sent, /TEMP B-TREE/);
  // Paging with the cursor still works.
  assert.deepEqual(q.account(db, VICTIM, 3, 100).history.map((x) => x.height), [99, 98, 97]);
});

test("an index from before the height columns is migrated in place", () => {
  const path = `${process.env.TEMP ?? "/tmp"}/idx-migrate-${process.pid}.db`;
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE blocks (hash TEXT PRIMARY KEY, height INTEGER NOT NULL, parent_hash TEXT NOT NULL, timestamp INTEGER NOT NULL,
      gas INTEGER NOT NULL, base_price TEXT NOT NULL, reward_address TEXT NOT NULL, tx_list_commitment TEXT NOT NULL,
      tx_count INTEGER NOT NULL, burned TEXT NOT NULL, priority_fees TEXT, canonical INTEGER NOT NULL, seen_at INTEGER NOT NULL);
    CREATE TABLE txs (hash TEXT NOT NULL, block_hash TEXT NOT NULL, position INTEGER NOT NULL, sender TEXT NOT NULL,
      nonce INTEGER NOT NULL, price TEXT NOT NULL, priority TEXT NOT NULL, definition TEXT, total_amount TEXT NOT NULL,
      gas INTEGER, min_gas INTEGER NOT NULL, fee_burned TEXT, fee_priority TEXT, PRIMARY KEY (hash, block_hash));
    CREATE TABLE transfers (tx_hash TEXT NOT NULL, block_hash TEXT NOT NULL, idx INTEGER NOT NULL, recipient TEXT NOT NULL,
      amount TEXT NOT NULL, PRIMARY KEY (tx_hash, block_hash, idx));
    INSERT INTO blocks VALUES ('0xb', 7, '0xa', 0, 0, '1', '0xr', '0xc', 1, '0', '0', 1, 0);
    INSERT INTO txs VALUES ('0xt', '0xb', 0, '0xs', 0, '1', '1', NULL, '5', 0, 0, NULL, NULL);
    INSERT INTO transfers VALUES ('0xt', '0xb', 0, '${VICTIM}', '5');`);
  old.close();
  const db = openDb(path);
  assert.equal((db.prepare("SELECT height FROM transfers").get() as { height: number }).height, 7);
  assert.equal(q.account(db, VICTIM, 10).history[0].height, 7);
  db.close();
});
