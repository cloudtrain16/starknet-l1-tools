import type { DatabaseSync } from "node:sqlite";
import { isHash } from "@zkorp/spq-client";

const BLOCK_COLS = `hash, height, parent_hash, timestamp, gas, base_price, reward_address, tx_list_commitment, tx_count,
  burned, priority_fees, canonical`;

export function status(db: DatabaseSync) {
  const head = db.prepare("SELECT hash, height FROM blocks WHERE canonical = 1 ORDER BY height DESC LIMIT 1").get() ?? null;
  const counts = db
    .prepare(
      `SELECT (SELECT MIN(height) FROM blocks) AS indexed_from,
        (SELECT COUNT(*) FROM blocks WHERE canonical = 0) AS orphaned_blocks,
        (SELECT COUNT(*) FROM reorgs) AS reorgs`,
    )
    .get();
  return { head, ...counts };
}

export function latestBlocks(db: DatabaseSync, limit: number, before?: number) {
  return db
    .prepare(`SELECT ${BLOCK_COLS} FROM blocks WHERE canonical = 1 AND height < ? ORDER BY height DESC LIMIT ?`)
    .all(before ?? Number.MAX_SAFE_INTEGER, limit);
}

/** A block by hash (canonical or not) or by height on the canonical chain, with its transactions. */
export function block(db: DatabaseSync, id: string) {
  const row = /^\d+$/.test(id)
    ? db.prepare(`SELECT ${BLOCK_COLS} FROM blocks WHERE canonical = 1 AND height = ?`).get(Number(id))
    : db.prepare(`SELECT ${BLOCK_COLS} FROM blocks WHERE hash = ?`).get(id);
  if (!row) return null;
  const txs = db
    .prepare(
      `SELECT t.hash, t.position, t.sender, t.nonce, t.total_amount, t.gas, t.fee_burned, t.fee_priority,
        (SELECT COUNT(*) FROM transfers x WHERE x.tx_hash = t.hash AND x.block_hash = t.block_hash) AS transfer_count
       FROM txs t WHERE t.block_hash = ? ORDER BY t.position`,
    )
    .all(row.hash as string);
  const siblings = db
    .prepare("SELECT hash, canonical FROM blocks WHERE height = ? AND hash != ?")
    .all(row.height as number, row.hash as string);
  return { ...row, transactions: txs, siblings };
}

/** Every block that held the transaction: one canonical at most, and any orphaned ones. */
export function transaction(db: DatabaseSync, hash: string) {
  const rows = db
    .prepare(
      `SELECT t.*, b.height, b.timestamp, b.base_price, b.canonical
       FROM txs t JOIN blocks b ON b.hash = t.block_hash WHERE t.hash = ? ORDER BY b.canonical DESC, b.height DESC`,
    )
    .all(hash);
  if (!rows.length) return null;
  const transfers = db
    .prepare("SELECT idx, recipient, amount FROM transfers WHERE tx_hash = ? AND block_hash = ? ORDER BY idx")
    .all(hash, rows[0].block_hash as string);
  return { ...rows[0], transfers, inclusions: rows.map((r) => ({ block_hash: r.block_hash, height: r.height, canonical: r.canonical })) };
}

/** An account's last stored state and its history on the canonical chain, newest first. */
export function account(db: DatabaseSync, address: string, limit: number, beforeHeight?: number) {
  const state = db.prepare("SELECT * FROM accounts WHERE address = ?").get(address) ?? null;
  const history = db
    .prepare(
      `SELECT * FROM (
         SELECT t.hash, b.height, b.timestamp, t.position, 'sent' AS direction, t.sender AS counterparty,
           t.total_amount AS amount, t.fee_burned, t.fee_priority,
           (SELECT COUNT(*) FROM transfers x WHERE x.tx_hash = t.hash AND x.block_hash = t.block_hash) AS transfer_count
         FROM txs t JOIN blocks b ON b.hash = t.block_hash WHERE b.canonical = 1 AND t.sender = ?1
         UNION ALL
         SELECT t.hash, b.height, b.timestamp, t.position, 'received', t.sender, group_concat(x.amount), NULL, NULL, COUNT(*)
         FROM transfers x JOIN txs t ON t.hash = x.tx_hash AND t.block_hash = x.block_hash
           JOIN blocks b ON b.hash = x.block_hash
         WHERE b.canonical = 1 AND x.recipient = ?1 AND t.sender != ?1 GROUP BY t.hash, b.hash
       ) WHERE height < ?2 ORDER BY height DESC, position DESC LIMIT ?3`,
    )
    .all(address, beforeHeight ?? Number.MAX_SAFE_INTEGER, limit)
    // Amounts are u128: summed here, not in SQLite's 64-bit integers.
    .map((r) => ({ ...r, amount: String((r.amount as string).split(",").reduce((s, a) => s + BigInt(a), 0n)) }));
  const rewards = db
    .prepare("SELECT COUNT(*) AS blocks, MAX(height) AS last_height FROM blocks WHERE canonical = 1 AND reward_address = ?")
    .get(address);
  return { address, state, history, rewards };
}

export function reorgs(db: DatabaseSync, limit: number) {
  return db.prepare("SELECT * FROM reorgs ORDER BY id DESC LIMIT ?").all(limit);
}

/** What `q` names in the index: a height, a block hash, a transaction hash or an address. */
export function search(db: DatabaseSync, q: string): { kind: "block" | "tx" | "account"; id: string } | null {
  q = q.trim().toLowerCase();
  if (/^\d+$/.test(q)) return { kind: "block", id: q };
  if (!q.startsWith("0x")) q = "0x" + q;
  if (!isHash(q)) return null;
  if (db.prepare("SELECT 1 FROM blocks WHERE hash = ?").get(q)) return { kind: "block", id: q };
  if (db.prepare("SELECT 1 FROM txs WHERE hash = ?").get(q)) return { kind: "tx", id: q };
  // Anything else 32 bytes long may be an address the index has not seen move yet.
  return { kind: "account", id: q };
}
