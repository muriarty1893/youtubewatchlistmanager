#!/usr/bin/env bash
# Installs the Watch Later phone panel on this computer (spec §8). Safe to run again: it only changes
# what isn't set up yet, and says what it did.
#   1. builds the extension, the phone app and the hub
#   2. the hub as the systemd user service wlm-hub (127.0.0.1:8792)
#   3. the USB tunnel for it in ~/.local/bin/phone-usb-hook
#   4. the "Watch Later" page in PhoneBox, after the Genel page
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
UNIT="$HOME/.config/systemd/user/wlm-hub.service"
HOOK="$HOME/.local/bin/phone-usb-hook"
ADB="$HOME/Android/Sdk/platform-tools/adb"
# the phone: PHONE_SERIAL, or the first device adb sees
SERIAL="${PHONE_SERIAL:-$("$ADB" devices 2>/dev/null | awk 'NR > 1 && $2 == "device" { print $1; exit }')}"
PHONEBOX="http://127.0.0.1:8765"
changed=0
say() { printf '  %s\n' "$1"; }

echo "==> Building"
(cd "$REPO" && npm run build >/dev/null)
say "built extension, phone app and hub"

echo "==> Hub service"
NODE="$(command -v node)"
want="[Unit]
Description=Watch Later phone panel hub (127.0.0.1:8792)
After=network.target

[Service]
ExecStart=$NODE $REPO/dist/hub/hub.mjs
Environment=WLM_HUB_STATIC=$REPO/dist/phone
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target"
mkdir -p "$(dirname "$UNIT")"
if [ ! -f "$UNIT" ] || [ "$(cat "$UNIT")" != "$want" ]; then
  printf '%s\n' "$want" > "$UNIT"
  systemctl --user daemon-reload
  changed=1
  say "wrote $UNIT"
fi
systemctl --user enable wlm-hub.service >/dev/null 2>&1
# a new build is picked up by restarting
systemctl --user restart wlm-hub.service
say "wlm-hub: $(systemctl --user is-active wlm-hub.service)"

echo "==> USB tunnel"
if [ -f "$HOOK" ] && ! grep -q 'reverse tcp:8792' "$HOOK"; then
  sed -i '/a reverse tcp:8791 tcp:8791/a\  a reverse tcp:8792 tcp:8792 >/dev/null 2>&1   # Watch Later phone panel (wlm-hub)' "$HOOK"
  systemctl --user restart phone-usb-hook.service
  changed=1
  say "added the 8792 tunnel to $HOOK"
fi
if [ -x "$ADB" ] && "$ADB" -s "$SERIAL" get-state >/dev/null 2>&1; then
  "$ADB" -s "$SERIAL" reverse tcp:8792 tcp:8792 >/dev/null
  say "tunnel open now (phone connected)"
fi

echo "==> PhoneBox page"
if curl -fsS "$PHONEBOX/api/settings" >/dev/null 2>&1; then
  # the build's fingerprint goes in the page's address: PhoneBox keeps the page open, and a new address makes it load the new build
  BUILD=$(sha1sum "$REPO/dist/phone/index.html" | cut -c1-10)
  added=$(python3 -I - "$PHONEBOX" "$BUILD" <<'PY'
import json, sys, urllib.request
base, build = sys.argv[1], sys.argv[2]
url = 'http://127.0.0.1:8792/?v=' + build
s = json.load(urllib.request.urlopen(base + '/api/settings'))
put = lambda: urllib.request.urlopen(urllib.request.Request(base + '/api/settings', data=json.dumps(s).encode(), method='PUT', headers={'Content-Type': 'application/json'}))
page = next((p for p in s['pages'] if p.get('id') == 'wlm'), None)
if page is not None:
    w = next((w for w in page['widgets'] if w.get('id') == 'wlm-app'), None)
    if w is not None and w['options'].get('url') != url:
        w['options']['url'] = url
        put()
        print('reloaded')
    else:
        print('no')
else:
    page = {'id': 'wlm', 'title': 'Watch Later', 'icon': '📺', 'enabled': True,
            'widgets': [{'id': 'wlm-app', 'type': 'html', 'x': 0, 'y': 0, 'w': 12, 'h': 6,
                         'options': {'html': '', 'url': url, 'transparent': True}}]}
    at = next((i + 1 for i, p in enumerate(s['pages']) if p.get('id') == 'overview'), 0)
    s['pages'].insert(at, page)
    req = urllib.request.Request(base + '/api/settings', data=json.dumps(s).encode(), method='PUT', headers={'Content-Type': 'application/json'})
    urllib.request.urlopen(req)
    print('yes')
PY
)
  if [ "$added" = yes ]; then changed=1; say "added the Watch Later page"; fi
  if [ "$added" = reloaded ]; then changed=1; say "the phone loads the new build"; fi
else
  say "PhoneBox isn't running: skipped the page (run this again later)"
fi

echo "==> Check"
code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8792/api/snapshot || true)
say "hub snapshot: HTTP $code (204 = waiting for the manager, 200 = has data)"
[ "$changed" = 0 ] && say "nothing changed: already installed"
exit 0
