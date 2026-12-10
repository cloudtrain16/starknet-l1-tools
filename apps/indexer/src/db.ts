import { DatabaseSync } from "node:sqlite";

/**
 * Every block the indexer has seen stays in `blocks`; `canonical` says whether it is on the
 * node's current chain. A reorg flips blocks to 0, so an orphaned block or transaction can
 * still be looked up and shown as such.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS blocks (
  hash TEXT PRIMARY KEY,
  height INTEGER NOT NULL,
  parent_hash TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  gas INTEGER NOT NULL,
  base_price TEXT NOT NULL,
  reward_address TEXT NOT NULL,
  tx_list_commitment TEXT NOT NULL,
  tx_count INTEGER NOT NULL,
  burned TEXT NOT NULL,
  priority_fees TEXT,
  canonical INTEGER NOT NULL,
  seen_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS blocks_height ON blocks(height, canonical);
CREATE INDEX IF NOT EXISTS blocks_reward ON blocks(reward_address, canonical);

CREATE TABLE IF NOT EXISTS txs (
  hash TEXT NOT NULL,
  block_hash TEXT NOT NULL REFERENCES blocks(hash),
  position INTEGER NOT NULL,
  sender TEXT NOT NULL,
  nonce INTEGER NOT NULL,
  price TEXT NOT NULL,
  priority TEXT NOT NULL,
  definition TEXT,
  total_amount TEXT NOT NULL,
  gas INTEGER,
  min_gas INTEGER NOT NULL,
  fee_burned TEXT,
  fee_priority TEXT,
  height INTEGER,
  PRIMARY KEY (hash, block_hash)
);

CREATE TABLE IF NOT EXISTS transfers (
  tx_hash TEXT NOT NULL,
  block_hash TEXT NOT NULL,
  idx INTEGER NOT NULL,
  recipient TEXT NOT NULL,
  amount TEXT NOT NULL,
  height INTEGER,
  PRIMARY KEY (tx_hash, block_hash, idx)
);

CREATE TABLE IF NOT EXISTS accounts (
  address TEXT PRIMARY KEY,
  exists_ INTEGER NOT NULL,
  balance TEXT NOT NULL,
  nonce INTEGER NOT NULL,
  pool_tx TEXT,
  at_height INTEGER NOT NULL,
  at_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reorgs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seen_at INTEGER NOT NULL,
  fork_height INTEGER NOT NULL,
  old_tip TEXT NOT NULL,
  new_tip TEXT NOT NULL,
  dropped INTEGER NOT NULL,
  added INTEGER NOT NULL,
  dropped_hashes TEXT NOT NULL
);
`;

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  // Databases from before the height columns: add and fill them once.
  for (const table of ["txs", "transfers"]) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes("height")) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN height INTEGER;
        UPDATE ${table} SET height = (SELECT height FROM blocks WHERE blocks.hash = ${table}.block_hash);`);
    }
  }
  db.exec(`DROP INDEX IF EXISTS txs_sender; DROP INDEX IF EXISTS transfers_recipient;
    CREATE INDEX IF NOT EXISTS txs_sender_height ON txs(sender, height, position);
    CREATE INDEX IF NOT EXISTS transfers_recipient_height ON transfers(recipient, height);`);
  return db;
}

/** Runs `fn` in one transaction: a sync step lands whole or not at all. */
export function tx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
