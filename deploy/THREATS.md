# Threat model of the public devnet

Scope: `deploy/compose.yml` on the VPS, `deploy/miner/compose.yml` on the miner's host, the images built by
`.github/workflows/images.yml`. The chain is a devnet: its coins have no value and it can be reset. What we
protect, in order: the VPS and what else runs on it; the zKorp accounts (Cloudflare, GitHub, Tailscale); the
service's availability; the devnet's state.

## RPC: `l1-rpc.zkorp.xyz` → gateway → API node and indexer

| An attacker tries to | What stops it |
|---|---|
| Call a method other than the six `spq_*`, reach the node's metrics, its peer port or any other path | The gateway forwards only `POST /v0` with methods from a fixed list, and a fixed list of `GET /api/...` indexer routes with validated parameters; everything else is 404/405. No node runs `--metrics-listen`. The gateway is not on the `p2p` network: it cannot open a producer's port at all. |
| Send huge bodies or batches to exhaust memory or CPU | Body capped at 32 KB (one transaction is ~16 KB of hex) before parsing, batch of at most 10 calls, header and request timeouts, at most 512 connections, a 128 MB memory cap. |
| Flood reads or submissions | Per-IP token buckets: 10 requests/s (burst 40), 6 submissions/min (burst 3); the buckets' memory is bounded (100,000 clients, idle ones swept). Cloudflare's own rate limiting in front is recommended (README). |
| Make the node verify signatures until it starves | Submissions are rate limited per IP before reaching the node; the node verifies each signature once; the API node is capped at 0.15 CPU and is not a producer, so a saturated API does not stop block production. |
| Spoof its IP to escape the limits | The gateway trusts `CF-Connecting-IP`, which Cloudflare sets. Only cloudflared can reach the gateway (internal `edge` network), so the header cannot come from anywhere else. |
| Drain the faucet (the devnet's funded accounts, whose keys are public by design) | Any transaction whose sender is a funded account is capped by the gateway at `SPQ_FAUCET_MAX_AMOUNT` (10^9 by default) and one per IP per 10 minutes. The 256 accounts hold ~10^15 each: draining them is not practical, and it would cost nothing real. |
| Read data it should not | There is nothing private on a devnet node: the API exposes only public chain data. The indexer's routes are read-only, `GET` only, every identifier validated and every SQL query parameterized with a page of at most 100 rows. |

## Explorer: `l1.zkorp.xyz`

| An attacker tries to | What stops it |
|---|---|
| Inject script (stored XSS through chain data, such as an address or a definition) | React escapes all text; no `dangerouslySetInnerHTML`; a per-request nonce CSP (`script-src 'nonce-…' 'strict-dynamic'`, no `unsafe-inline`, no third-party origin, `object-src 'none'`, `base-uri 'none'`). |
| Use it to write anything | It has no server route that writes: pages read the API node and the indexer; search is a `GET` that redirects. |
| Frame it, sniff types, leak referrers | `frame-ancestors 'none'` and `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, HSTS, no `X-Powered-By`. |
| Exhaust it with page loads (every page renders per request) | 0.15 CPU and 384 MB caps keep the rest of the VPS safe; availability relies on Cloudflare's rate limiting. **Open**, see below. |

## Wallet: `l1-wallet.zkorp.xyz`

| An attacker tries to | What stops it |
|---|---|
| Steal a user's keys through injected script | Static files only, served by Caddy with a hash-based CSP: only this build's two inline scripts (by SHA-256), its own files and WebAssembly run; `connect-src` is the site and the RPC origin only; `default-src 'none'`. The phrase is encrypted at rest (AES-256-GCM, PBKDF2 600,000) and the seed lives in a Web Worker. |
| Mislead users into storing value | A permanent "DEVNET ONLY — no real funds" banner on every screen; the wallet refuses a node that has no funded accounts (not a devnet). |
| Attack the server | Caddy serves files from `/srv`, read only, as `nobody`, with its admin API off and no other route. |

## The tunnel (cloudflared)

| An attacker tries to | What stops it |
|---|---|
| Reach a node or the indexer through a mistaken tunnel route | cloudflared is only on `edge` (and `egress` for the Internet): the nodes and the indexer are not on that network, so no route can reach them. |
| Steal the tunnel token | It is in a file outside the repository (mode 600, owner `spq`), passed as an environment file; never in the image or in Git. With it, someone could run a connector that receives this tunnel's traffic: rotate it in Cloudflare if it leaks. |

## The miner link (Tailscale)

| An attacker tries to | What stops it |
|---|---|
| Connect to a producer's peer port from the Internet | The relays are published on the VPS's Tailscale address only, never on `0.0.0.0`; the peer protocol has no authentication or encryption upstream, so this is essential. |
| Out-mine our miner and rewrite the chain (our difficulty is tiny: any CPU can) | Only tailnet devices can reach the relays. **The tailnet ACL must allow the relays' ports from the miner's host only** (to check in the Tailscale console). |
| Use the miner's host as a way in | The miner publishes no port and listens on nothing reachable; it only dials out. It runs as non-root, read only, no capabilities, 0.25 CPU, 256 MB. |

## Supply chain

- Node image: upstream's own `Dockerfile` at a pinned commit (`UPSTREAM_COMMIT`), base images pinned by digest
  upstream; built in GitHub Actions with provenance attestations.
- Application images: base images pinned by digest, `npm ci` from the lockfile, the signer's WebAssembly vendored
  with its SHA-256 (`packages/wallet-core/signer/SOURCE.md`).
- Third-party images in `compose.yml` (cloudflared, Caddy, socat) are pinned by digest; Actions are pinned by
  commit SHA. The VPS pulls digests, never tags.

## Coexistence with the rest of the VPS

- Total caps 0.97 CPU and ~1.8 GB of memory, logs capped at 30 MB per container: other workloads keep the rest.
- No container shares the host's network, PID or IPC namespace; none is privileged, all drop every capability
  and set `no-new-privileges`; all root filesystems are read only.
- The `p2p`, `rpc` and `edge` networks are internal: no route to the Internet. They are still Docker bridges, and
  the host has an address on each: a container can reach any host service listening on `0.0.0.0` through its
  bridge's gateway. See the open risks.

## Risks left open

1. **Every container can reach the host through its bridge's gateway**, internal networks included: any host
   service bound on `0.0.0.0` is reachable from the stack. Close it on the host with a `DOCKER-USER` /
   `INPUT` rule dropping traffic from the stack's bridges to the host (needs root), or run the stack on a host
   that serves nothing else.
2. **Whoever runs the stack controls Docker**, which is equivalent to root on the host. Use a dedicated account
   for it, not one shared with other workloads.
3. **Host patching** is outside this repository: keep the host updated.
4. **Explorer availability.** Every page renders on request and calls the node and the indexer; the explorer has
   no rate limit of its own. Cloudflare's rate limiting (README) is the control; without it, a flood can make
   the explorer slow (not the producers, which have their own CPU).
5. **Peer protocol.** No authentication or encryption upstream: the tailnet ACL is the only thing standing
   between the producers and a hostile miner or a crafted peer message. Upstream lists session authentication as
   not done.
6. **The node is unaudited** (upstream says so): a crafted transaction or block could crash or stall a node.
   Containers restart (`unless-stopped`), and nothing outside the devnet depends on it.
7. **Next.js, Caddy, cloudflared and Node** get security releases: the digests must be bumped by hand. There is no
   automated update yet.
