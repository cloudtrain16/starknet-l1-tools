# Node API feedback from building a block explorer

*Draft for the Starknet L1 forum (https://community.starknet.io/c/l1/29). Not posted yet.*

---

**Title:** Feedback on the node JSON-RPC API (v0.1.0) from building an explorer and indexer

Hi all, we (zKorp) built a block explorer, an indexer and a small typed TypeScript client against the node's
JSON-RPC API (`--api-listen`, `api_version` 0.1.0, commit `3de81e7`), on a local devnet. The API is pleasant to
work with: consistent formats, readable errors, idempotent submission, batches, and an open CORS policy that let
us call it from a browser. Below is what we had to work around, most painful first. Each item says what we did
instead, so you can judge the cost of the gap. Happy to be told that some of this is already planned.

### 1. No per-transaction gas or fee (no receipt)

`spq_getBlock` gives the block's total `gas` and `base_price`, but nothing per transaction. A transaction's gas
depends on how many of its recipients had no record yet (+20,000 each), which the API cannot tell after the
fact: `spq_getAccount` reads at the tip only. Our indexer re-implements `ledger_core::gas::tx_gas` in
TypeScript, then attributes the block's remaining gas to the transactions whose recipients it has never seen,
and gives up (shows "n/a") when that is ambiguous. So the burned fee and the priority fee per transaction, and
the producer's priority-fee income per block, are only shown when the arithmetic happens to be unambiguous.

**Ask:** a receipt in `spq_getTransactionStatus` (for `included`) and in each body of `spq_getBlock` with
`bodies`: `gas`, `burned`, `priority_fee`, and the `created_records` count. The block could also give its
`reward` and `priority_fees`.

### 2. No account history, and no historical reads

There is no way to list an account's transactions, and `at` only accepts the current tip (`TIP_MOVED`
otherwise), so there is no balance at a past block either. Every explorer or wallet must run an indexer that
follows every block from genesis, keeps every body, and handles reorgs itself, just to show "your last ten
transfers". That is the biggest piece of our stack (`apps/indexer`, SQLite).

**Ask:** either `spq_getAccountTransactions(address, before?, limit)` on nodes that opt into an index, or at least
`spq_getAccount` with `at` = any block of the current chain (the undo records seem to make this possible).

### 3. Header fields that make this chain special are not exposed

The block result has no proof-of-work data: no Bitcoin-format AuxPoW seal (parent header, coinbase, merkle
branch), no target, no work, no cumulative chain work. There is also no proven height: `spq_proven_height`
exists as a Prometheus metric but not in the API, and the block result does not say whether a block is covered
by a verified authorization proof. These are the properties people will want to see on an explorer for this
chain, and today we can only display "not exposed by the API".

**Ask:** `seal` (hex, or decoded), `target`, `chain_work` in `spq_getBlock`; `proven_height` (and the hash) in
`spq_getTip` or `spq_getNetwork`; `block_reward`, `block_gas_limit` and the gas schedule in `spq_getNetwork`.

### 4. No stream of new blocks or reorgs

Clients poll `spq_getTip` and walk back by height and parent hash to find the fork point. On a chain where
reorgs are expected this is easy to get subtly wrong (the chain can move between two `spq_getBlock` calls; we
check parent links and restart the step). Worse, a client misses every short-lived branch that lives between
two polls: on our devnet the node logged `reorg height=43 … dropped=1 added=2` while our indexer, polling every
200 ms, never saw the dropped block, so the reorg is invisible to anyone using the API.

**Ask:** a subscription (WebSocket or SSE) of `{connected: [blocks], disconnected: [blocks]}` events, or a
`spq_getChainChanges(since_hash)` that returns the blocks disconnected and connected since a block the client
knows.

### 5. Signatures and public keys cannot be read

`spq_getBlock` with `bodies` returns the body only. An explorer cannot show which key signed, the scheme, or let
anyone re-verify a signature. We understand signatures may be dropped after proofs (`--replace-signatures`);
returning them when held, or `null` with a reason, would be enough.

### 6. Orphaned blocks and reorg-dropped transactions

`spq_getBlock(hash)` answers `null` for a block the node no longer stores, and `spq_getTransactionStatus` answers
`unknown` for a transaction that a reorg took out and that was not re-pooled, which is indistinguishable from
"never seen". A `dropped_by_reorg` status (with the old block hash) would let wallets explain what happened.

### 7. Account rules are not readable yet

Delayed transfers, guardian, watchtowers and alerts are not executed by the node yet, so this is early, but a
read method for an account's config, its queue of delayed transfers and active alerts should come with the
feature, as wallets and explorers will need to show "this transfer executes at T, cancellable".

### 8. Smaller things

- No key derivation standard: the seed is 48 bytes (three times the 16-byte security parameter), so BIP-39
  24-word phrases (32 bytes) do not map onto it directly. A recommended derivation would let wallets interoperate.
- `spq_getNetwork` could carry a human-readable network name next to `network_id`.
- Fee estimation: only `next_base_price`. A `spq_getFeeHistory(blocks)` (base price, gas used, priority
  percentiles) would help wallets pick a priority.
- `GET /health` is great; a version endpoint without JSON-RPC (or `node_commit` filled by default builds) would
  help operators.

Thanks for opening the code. Our explorer and client are Apache-2.0; happy to share them or to test API changes
on a devnet.
