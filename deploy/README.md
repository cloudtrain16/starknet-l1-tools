# Deploying the public devnet

A public Starknet L1 **devnet** (no value, resettable): two block producers, an API node, the indexer, the RPC
gateway, the explorer and the wallet on one VPS, published only through a Cloudflare tunnel, and one miner on
another machine, reaching the producers over Tailscale. Nothing here is compiled on the VPS: images come from
the `Images` workflow (`.github/workflows/images.yml`) on ghcr.io, pinned by digest. Read
[`THREATS.md`](THREATS.md) before deploying.

```
 Internet ──HTTPS──▶ Cloudflare ──tunnel (outbound from the VPS)──┐
                                                                  │
 VPS ─────────────────────────────────────────────────────────────┼──────────────────────────
   network egress (bridge)       cloudflared ◀────────────────────┘
   network edge (internal)        │      │         │
                                  ▼      ▼         ▼
                            explorer   wallet   gateway         l1.zkorp.xyz → explorer:3000
                               │      (static)     │            l1-wallet.zkorp.xyz → wallet:8080
   network rpc (internal)      ├──────────────┬────┤            l1-rpc.zkorp.xyz → gateway:8080
                               ▼              ▼    ▼
                              api ◀──────── indexer
   network p2p (internal)      │
                     producer-0 ◀──▶ producer-1
                         ▲               ▲
                  miner-relay-0    miner-relay-1   (network miner, published on the VPS's Tailscale IP, :9000/9001 only)
 ─────────────────────────┼───────────────┼───────────────────────────────────────────────────
                          └─── Tailscale ─┴──── miner host: miner (1 thread, 25 % of a core, outbound only)
```

## What is exposed, and what is not

| Reachable from | What | How |
|---|---|---|
| Internet (via Cloudflare) | Explorer pages (read only) | `l1.zkorp.xyz` → `explorer:3000` |
| Internet (via Cloudflare) | Wallet static files | `l1-wallet.zkorp.xyz` → `wallet:8080` |
| Internet (via Cloudflare) | `POST /v0` with the six `spq_*` methods; `GET /api/...` read-only indexer routes | `l1-rpc.zkorp.xyz` → `gateway:8080` |
| Tailnet only | The producers' peer port, through two TCP relays | `$TAILSCALE_IP:9000`, `:9001` |
| Nobody outside Docker | The node API (`api:9545`), the peer ports, the indexer (`indexer:8787`), any metrics (none enabled) | internal networks, no published port |

No container publishes a port on `0.0.0.0`. cloudflared is the only container with Internet egress, and it
sits on the `edge` network only: even a misconfigured tunnel route cannot reach a node or the indexer.

Docker networks, internal ones included, do not keep containers away from the host: the host has an address on
every bridge. The host firewall in `deploy/firewall/` does that, and is part of the deployment, not an option:
- no container may open a connection to the host itself (any bridge), nor reach it through a broadcast or
  multicast address;
- cloudflared may only reach Cloudflare's tunnel ports (tcp 7844 and 443, udp 7844), never a private, CGNAT
  (tailnet) or link-local address;
- the relays never open a connection;
- the relays' ports only accept traffic that came in on `tailscale0`.

It was tested on a Docker host: before it, every container reached a service bound on the host's `0.0.0.0`;
after it, none did, and the chain, the explorer and the wallet worked as before.

## One-time setup

1. **Images.** Run the `Images` workflow (Actions → Images → Run workflow) on `main`. Its summary lists one
   `SPQ_*_IMAGE=ghcr.io/...@sha256:...` line per image. Make the five `spq-*` packages public (or give the VPS
   a read-only token: `docker login ghcr.io`). Set the repository variables `SPQ_RPC_URL` and
   `SPQ_EXPLORER_URL` first if the hostnames differ from the defaults: the wallet bakes them in.
2. **DNS and tunnel** (Cloudflare account that holds `zkorp.xyz`): Zero Trust → Networks → Tunnels → create a
   new tunnel (type cloudflared), name it `spq-devnet`, copy its token. Add three public hostnames:
   `l1.zkorp.xyz` → `http://explorer:3000`, `l1-wallet.zkorp.xyz` → `http://wallet:8080`,
   `l1-rpc.zkorp.xyz` → `http://gateway:8080`. One-level names keep Cloudflare's free certificate
   (`*.zkorp.xyz`); `wallet.l1.zkorp.xyz` would need an advanced certificate. This tunnel is separate from
   any other on the machine; it does not touch them.
3. **Cloudflare rules:** rate limiting on all three names, not only the RPC: e.g. 60 requests/min per IP on
   `l1.zkorp.xyz` (every explorer page renders on request), 120 on `l1-rpc.zkorp.xyz`; block request bodies
   over 64 KB; Bot Fight Mode. The gateway and the explorer enforce their own per-IP limits too (IPv6 per /64).
4. **A dedicated account.** The stack runs as its own Unix account, `spq`, the only member of the `docker`
   group (membership of `docker` is root on the host). No other workload, agent or service runs as `spq`, and
   `spq` holds no key to any other machine.
5. **On the VPS**, as `spq`:
   ```bash
   git clone https://github.com/z-korp/starknet-l1-tools && cd starknet-l1-tools
   git checkout <reviewed tag>          # deploy a tag that was reviewed, not whatever main holds
   install -d -m 700 ~/.config/spq-devnet
   (umask 022; printf '%s' '<token>' > ~/.config/spq-devnet/tunnel_token)
   cp deploy/.env.example deploy/.env   # then fill in the image digests and TAILSCALE_IP
   ```
   **Tunnel token.** The token is a file, mounted into cloudflared as a secret and read with `--token-file`:
   never an environment variable, which `docker inspect` and `/proc` would show. cloudflared runs as uid 65532
   and the file keeps its host mode inside the container, so the file is world-readable (644) inside a
   directory only `spq` can enter (700): no other account can reach it.
6. **Host firewall** (root): install `deploy/firewall/vps.sh` as `/usr/local/sbin/spq-firewall.sh` and
   `deploy/firewall/spq-firewall.service` in `/etc/systemd/system/`, set `TAILSCALE_IP` in the unit, then
   `systemctl enable --now spq-firewall`. Check with `iptables -t mangle -S SPQ-GUARD`.
7. **Tailscale:** the tailnet ACL lets the miner's host, and only it, reach `$TAILSCALE_IP:9000-9001/tcp`.
   No other rule from the VPS's tag towards the miner's host.
8. **On the miner's host**: copy `deploy/miner/` and fill `deploy/miner/.env` from `.env.example`, with the
   same chain values, and install `deploy/firewall/miner-host.sh` the same way (with `VPS_TAILSCALE_IP`): the
   miner's bridge may then reach the relays and nothing else (not the host, its LAN or the rest of the
   tailnet). Running the miner in a small dedicated VM is simpler still.

## Deploy

```bash
cd ~/starknet-l1-tools && git fetch --tags && git checkout <reviewed tag>
docker compose -f deploy/compose.yml --env-file deploy/.env pull
docker compose -f deploy/compose.yml --env-file deploy/.env up -d
docker compose -f deploy/compose.yml --env-file deploy/.env ps
```
On the miner's host: `docker compose -f deploy/miner/compose.yml --env-file deploy/miner/.env --profile miner-host up -d`.
Without `--profile miner-host` and `MINER_HOST` set, that file starts nothing: the miner cannot be started on
the VPS by mistake.

Check: `https://l1-rpc.zkorp.xyz/health` answers `{"status":"ok"}`, the explorer shows a growing height, and
`docker compose ... logs --tail 5 producer-0` shows `new tip` lines. The gateway takes about a minute and a
half to start at its CPU cap (it derives the 256 faucet addresses).

## Roll back

Images are pinned by digest in `deploy/.env`, which is kept outside the repository: keep the previous file.
```bash
cp deploy/.env.previous deploy/.env
docker compose -f deploy/compose.yml --env-file deploy/.env up -d
```
Chain data lives in named volumes and survives a rollback, as long as the node image reads the same storage
format. Upstream refuses a database file of another format version: if a node does not start after an image
change, reset the chain.

## Reset the chain

A new chain from genesis (all balances and history gone, which is fine on a devnet):
```bash
docker compose -f deploy/compose.yml --env-file deploy/.env down
docker volume rm spq-devnet_producer-0 spq-devnet_producer-1 spq-devnet_api spq-devnet_indexer
docker compose -f deploy/compose.yml --env-file deploy/.env up -d
```
and on the miner's host `docker compose -f deploy/miner/compose.yml --env-file deploy/miner/.env --profile miner-host down -v`, then `up -d`.
Changing `SPQ_NETWORK`, `SPQ_BLOCK_INTERVAL_SECS` or `SPQ_DIFFICULTY` also needs a reset, on both machines.

## The miner

- **Where:** only on its own host, never on the VPS. It dials the two relays on the VPS's
  Tailscale address; it listens on nothing reachable, publishes no port, and has no other way in.
- **Protocol:** the node's own peer protocol over plain TCP (port 9000 of each producer). It has no
  authentication and no encryption yet upstream: it must never be reachable from the Internet. Tailscale
  gives it both.
- **When it is away** (its host restarts): the producers stop making blocks, cleanly. The API, the
  explorer and the wallet keep answering, transactions wait in the pool, and the chain resumes by itself when
  the miner reconnects (tested: 3 minutes without a miner, then the pending transaction was in the first new
  block, 36 s after the restart). There is no catching up to do: with `--fixed-difficulty`, the next blocks
  come at the usual pace.
- **Pace:** the miner hashes on one thread; `cpus: 0.25` caps it at a quarter of a core. With
  `--fixed-difficulty`, the block interval is `SPQ_DIFFICULTY / hash rate`. To calibrate on its host, read two
  of its status lines a minute apart (`docker logs ... | grep hashes=`): `SPQ_DIFFICULTY ≈ hashes per second ×
  20` for 20 s blocks. Proof of work is random: intervals spread around the mean (often 2 to 60 s).

## Resources

| Service | CPU | Memory |
|---|---|---|
| producer-0, producer-1, api | 0.15 each | 256 MB each |
| indexer | 0.10 | 256 MB |
| gateway | 0.10 | 128 MB |
| explorer | 0.15 | 384 MB |
| wallet (Caddy) | 0.03 | 64 MB |
| cloudflared | 0.10 | 128 MB |
| two relays | 0.02 each | 32 MB each |
| **Total** | **0.97 CPU** | **≈ 1.8 GB** |

Logs are capped at 3 × 10 MB per container. Storage was not measured over a long run: a fresh chain of 52
blocks takes 240 KB per node (mostly the database's fixed overhead) and each transaction keeps its ~8 KB
signature. Watch `docker system df -v` the first weeks; reset the chain if it grows past a few GB.
