#!/bin/sh
# cloudflared runs on the host, so its requests reach this container from the Docker gateway.
# Only that address may say who the visitor is; anyone else could forge the header.
# Without this, all visitors would share one login limit.
set -eu

config=/etc/nginx/conf.d/real-visitor-address.conf
gateway="$(ip route | awk '$1 == "default" { print $3; exit }')"

if [ -z "$gateway" ]; then
  rm -f "$config"
  echo "$0: WARNING: no Docker gateway found; all visitors will share one address" >&2
  exit 0
fi

printf 'set_real_ip_from %s;\nreal_ip_header CF-Connecting-IP;\n' "$gateway" > "$config"
echo "$0: visitor addresses are accepted from $gateway"
