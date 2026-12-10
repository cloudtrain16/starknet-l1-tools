#!/bin/sh
# Host firewall for the devnet's VPS: what Docker's own rules do not cover. Run as root, after
# docker and tailscaled have started (spq-firewall.service does that), and again after any change.
#   TAILSCALE_IP=<the VPS's Tailscale IPv4> sh vps.sh          # install or refresh
#   sh vps.sh --remove                                          # take it all out
# The rules live in their own chain of the mangle table, jumped to first from PREROUTING: they act
# before the chains Docker, Tailscale and UFW rewrite, and refreshing them never touches those.
set -eu
CHAIN=SPQ-GUARD

if [ "${1:-}" = "--remove" ]; then
  while iptables -t mangle -D PREROUTING -j "$CHAIN" 2>/dev/null; do :; done
  iptables -t mangle -F "$CHAIN" 2>/dev/null || true
  iptables -t mangle -X "$CHAIN" 2>/dev/null || true
  exit 0
fi
: "${TAILSCALE_IP:?set TAILSCALE_IP to the VPS's Tailscale IPv4}"
echo "$TAILSCALE_IP" | grep -Eq '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' || { echo "TAILSCALE_IP must be an IPv4 address" >&2; exit 1; }

iptables -t mangle -N "$CHAIN" 2>/dev/null || iptables -t mangle -F "$CHAIN"
iptables -t mangle -C PREROUTING -j "$CHAIN" 2>/dev/null || iptables -t mangle -I PREROUTING 1 -j "$CHAIN"
add() { iptables -t mangle -A "$CHAIN" "$@"; }

# 1. No container reaches a service of the host, through any bridge's gateway (internal networks
#    included). Only connections a container opens are dropped: replies to connections the host
#    opened (published ports going through docker-proxy) still pass.
add -i spq-+ -m conntrack --ctstate NEW -m addrtype --dst-type LOCAL -j DROP
#    Nor through the bridge's broadcast or a multicast address (UDP reaches host services that way);
#    the containers use neither DHCP nor mDNS.
add -i spq-+ -m addrtype --dst-type BROADCAST -j DROP
add -i spq-+ -m addrtype --dst-type MULTICAST -j DROP

# 2. cloudflared (spq-egress) may open connections to Cloudflare's tunnel ports only, and never to
#    a private, CGNAT (tailnet) or link-local address.
for net in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 100.64.0.0/10 169.254.0.0/16; do
  add -i spq-egress -m conntrack --ctstate NEW -d "$net" -j DROP
done
add -i spq-egress -m conntrack --ctstate NEW -p tcp -m multiport --dports 7844,443 -j RETURN
add -i spq-egress -m conntrack --ctstate NEW -p udp --dport 7844 -j RETURN
add -i spq-egress -m conntrack --ctstate NEW -j DROP

# 3. The miner relays (spq-miner) only accept connections; they never open one.
add -i spq-miner -m conntrack --ctstate NEW -j DROP

# 4. The relays' ports are for the tailnet only: Docker's DNAT matches the destination address,
#    not the interface, so drop anything aimed at them that did not come in on tailscale0.
add ! -i tailscale0 -d "$TAILSCALE_IP" -p tcp -m multiport --dports 9000,9001 -j DROP

iptables -t mangle -S "$CHAIN"
