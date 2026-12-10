import { SpqClient } from "@zkorp/spq-client";

/** Both are read on the server: the browser never calls the node or the indexer itself. */
export const node = new SpqClient(process.env.SPQ_RPC_URL ?? "http://127.0.0.1:9545/v0", { timeoutMs: 5_000 });
const INDEXER = process.env.INDEXER_URL ?? "http://127.0.0.1:8787";

/** GET on the indexer's API; null for a 404 or an empty answer. */
export async function indexer<T = any>(path: string): Promise<T | null> {
  const r = await fetch(`${INDEXER}/api/${path}`, { cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`indexer ${path}: HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

/** `p` settled: its value, or undefined if it failed (a node or indexer that is down). */
export async function maybe<T>(p: Promise<T>): Promise<T | undefined> {
  try {
    return await p;
  } catch {
    return undefined;
  }
}
