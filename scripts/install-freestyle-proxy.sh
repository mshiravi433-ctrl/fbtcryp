#!/usr/bin/env bash
# Explicit operator action on the Freestyle VM, never run by npm/build hooks.
# Installs ONLY the fixed-port HTTP bridge; never stops or replaces the API.
set -euo pipefail
fail() { printf 'STOP: %s\n' "$*" >&2; exit 1; }
unit=fbt-freestyle-proxy.service
unit_file="/etc/systemd/system/$unit"
marker='# Managed by FBT install-freestyle-proxy.sh'
source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source_file="$source_dir/freestyle-public-proxy.cjs"

# A fresh dashboard terminal may not source nvm. Use the known installed Node
# before checking PATH, and never install another runtime automatically.
node_bin="$HOME/.nvm/versions/node/v24.23.0/bin/node"
if [[ ! -x "$node_bin" ]]; then node_bin=$(command -v node || true); fi
[[ -n "$node_bin" && -x "$node_bin" ]] || fail 'NODE_NOT_FOUND: load nvm first; no runtime was installed.'
node_bin=$(readlink -f -- "$node_bin")
for command in curl ss systemctl install mktemp; do command -v "$command" >/dev/null || fail "MISSING_COMMAND: $command"; done
[[ -d /run/systemd/system ]] || fail 'SYSTEMD_UNAVAILABLE: no service was installed.'
[[ -r "$source_file" ]] || fail 'PROXY_SOURCE_MISSING: run this script from the updated checkout.'
"$node_bin" --check "$source_file"

printf 'Checking existing production API on port 8787...\n'
curl --fail --silent --show-error --max-time 8 http://127.0.0.1:8787/api/health >/dev/null \
  || fail 'API_8787_UNAVAILABLE: restore the production API first. Nothing was stopped.'

if [[ -e "$unit_file" ]] && ! grep -qFx "$marker" "$unit_file"; then
  fail "UNMANAGED_SERVICE: refusing to overwrite $unit_file"
fi
listeners=$(ss -H -ltn 'sport = :5173')
if [[ -n "$listeners" ]] && ! systemctl is-active --quiet "$unit"; then
  printf '%s\n' "$listeners" >&2
  fail 'PORT_5173_BUSY: another process owns this port. Nothing was killed; send ss -ltnp output.'
fi

# Privileges are deliberately non-interactive: never ask for or read passwords.
if [[ $(id -u) -eq 0 ]]; then
  admin=()
else
  command -v sudo >/dev/null || fail 'ADMIN_REQUIRED: sudo is unavailable; no service was installed.'
  sudo -n true 2>/dev/null || fail 'ADMIN_REQUIRED: non-interactive service installation is not permitted. No password was requested.'
  admin=(sudo -n)
fi

user=$(id -un)
group=$(id -gn)
[[ "$user" =~ ^[a-zA-Z0-9_-]+$ && "$group" =~ ^[a-zA-Z0-9_-]+$ ]] || fail 'UNSUPPORTED_ACCOUNT_NAME'
destination="$HOME/.local/share/fbt"
[[ "$node_bin" =~ ^/[a-zA-Z0-9_./-]+$ && "$destination" =~ ^/[a-zA-Z0-9_./-]+$ ]] || fail 'UNSUPPORTED_PATH: refusing to generate an ambiguous service command.'
mkdir -p -- "$destination"
# This separate filename does not overwrite the earlier hand-written proxy.
install -m 0644 -- "$source_file" "$destination/freestyle-public-proxy.cjs"
tmp=$(mktemp)
trap 'rm -f -- "$tmp"' EXIT
cat > "$tmp" <<UNIT
$marker
[Unit]
Description=FBT public port bridge (5173 to existing production 8787)
After=network.target
StartLimitIntervalSec=0

[Service]
Type=simple
User=$user
Group=$group
ExecStart=$node_bin $destination/freestyle-public-proxy.cjs
Restart=always
RestartSec=3
TimeoutStopSec=8
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=read-only
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
UNIT
"${admin[@]}" install -m 0644 -- "$tmp" "$unit_file"
"${admin[@]}" systemctl daemon-reload
"${admin[@]}" systemctl enable "$unit"
"${admin[@]}" systemctl restart "$unit"

# Bound readiness check: report a failed install instead of claiming success.
for attempt in 1 2 3 4 5; do
  if systemctl is-active --quiet "$unit" && curl --fail --silent --max-time 3 \
      -H 'Host: fbt.style.dev' http://127.0.0.1:5173/api/health >/dev/null; then
    printf '\nPROXY READY: 5173 -> 8787; starts at VM boot, independent of this terminal.\n'
    printf 'The production API on 8787 was not restarted. Verify the public domain separately.\n'
    exit 0
  fi
  sleep 1
done
systemctl --no-pager --full status "$unit" || true
fail "PROXY_NOT_READY: inspect journalctl -u $unit -n 30 --no-pager."
