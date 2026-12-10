#!/bin/sh
# Host firewall for the miner's host: the miner's bridge (spq-miner) may reach the producers'
# relays on the VPS's Tailscale address, ports 9000-9001, and nothing else: not this host, not its
# LAN, not the rest of the tailnet, not the Internet. Run as root after docker starts.
#   VPS_TAILSCALE_IP=<the VPS's Tailscale IPv4> sh miner-host.sh     # install or refresh
#   sh miner-host.sh --remove
# On a firewalld host, check after a `firewall-cmd --reload` that the chain is still there (it
# uses iptables' mangle table, which firewalld's own nftables tables do not flush), or run the
# miner in a small dedicated VM instead, which makes this file unnecessary.
set -eu
CHAIN=SPQ-MINER

if [ "${1:-}" = "--remove" ]; then
  while iptables -t mangle -D PREROUTING -j "$CHAIN" 2>/dev/null; do :; done
  iptables -t mangle -F "$CHAIN" 2>/dev/null || true
  iptables -t mangle -X "$CHAIN" 2>/dev/null || true
  exit 0
fi
: "${VPS_TAILSCALE_IP:?set VPS_TAILSCALE_IP to the VPS's Tailscale IPv4}"
echo "$VPS_TAILSCALE_IP" | grep -Eq '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' || { echo "VPS_TAILSCALE_IP must be an IPv4 address" >&2; exit 1; }

iptables -t mangle -N "$CHAIN" 2>/dev/null || iptables -t mangle -F "$CHAIN"
iptables -t mangle -C PREROUTING -j "$CHAIN" 2>/dev/null || iptables -t mangle -I PREROUTING 1 -j "$CHAIN"
add() { iptables -t mangle -A "$CHAIN" "$@"; }

add -i spq-miner -m conntrack --ctstate NEW -m addrtype --dst-type LOCAL -j DROP
add -i spq-miner -m conntrack --ctstate NEW ! -d "$VPS_TAILSCALE_IP" -j DROP
add -i spq-miner -m conntrack --ctstate NEW -p tcp -m multiport ! --dports 9000,9001 -j DROP
add -i spq-miner -m conntrack --ctstate NEW ! -p tcp -j DROP

iptables -t mangle -S "$CHAIN"
