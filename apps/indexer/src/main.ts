import { createServer } from "node:http";
import { SpqClient } from "@zkorp/spq-client";
import { openDb } from "./db.ts";
import { syncOnce, ChainMoved } from "./sync.ts";
import * as q from "./queries.ts";

const RPC_URL = process.env.SPQ_RPC_URL ?? "http://127.0.0.1:9545/v0";
const DB_PATH = process.env.INDEXER_DB ?? "indexer.db";
const PORT = Number(process.env.INDEXER_PORT ?? 8787);
const START_HEIGHT = Number(process.env.START_HEIGHT ?? 0);
const POLL_MS = Number(process.env.POLL_MS ?? 1000);

const db = openDb(DB_PATH);
const node = new SpqClient(RPC_URL);

// shortcut: polls spq_getTip, since the API has no block stream; switch to a subscription once the node offers one.
async function loop() {
  for (;;) {
    try {
      const r = await syncOnce(db, node, START_HEIGHT);
      if (r.dropped) console.log(`reorg: dropped ${r.dropped}, added ${r.added}, tip ${r.tip?.height}`);
      else if (r.added) console.log(`+${r.added} block(s), tip ${r.tip?.height}`);
    } catch (e) {
      if (!(e instanceof ChainMoved)) console.error("sync:", e instanceof Error ? e.message : e);
    }
    await new Promise((res) => setTimeout(res, POLL_MS));
  }
}

const limitOf = (u: URL, d = 20) => Math.min(Number(u.searchParams.get("limit") ?? d) || d, 100);
const beforeOf = (u: URL) => (u.searchParams.has("before") ? Number(u.searchParams.get("before")) : undefined);

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const [, api, route, id] = url.pathname.split("/");
  let body: unknown;
  if (api !== "api") body = undefined;
  else if (route === "status") body = q.status(db);
  else if (route === "blocks") body = q.latestBlocks(db, limitOf(url), beforeOf(url));
  else if (route === "block" && id) body = q.block(db, id.toLowerCase());
  else if (route === "tx" && id) body = q.transaction(db, id.toLowerCase());
  else if (route === "account" && id) body = q.account(db, id.toLowerCase(), limitOf(url, 50), beforeOf(url));
  else if (route === "reorgs") body = q.reorgs(db, limitOf(url));
  else if (route === "search") body = q.search(db, url.searchParams.get("q") ?? "");
  // null (nothing found) and an unknown route are both 404, so a client never mistakes the error body for data.
  res.writeHead(body == null ? 404 : 200, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
  });
  res.end(JSON.stringify(body ?? null));
}).listen(PORT, () => console.log(`indexer: ${RPC_URL} -> ${DB_PATH}, API on http://127.0.0.1:${PORT}/api`));

loop();
