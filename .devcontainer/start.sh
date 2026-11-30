#!/usr/bin/env bash
# Starts the app inside a GitHub Codespace and makes port 4000 public,
# so https://<codespace-name>-4000.app.github.dev works for anyone with the link.
cd "$(dirname "$0")/.."
[ -f dist-server/index.js ] || npm run build
if ! curl -sf http://127.0.0.1:4000/api/health >/dev/null; then
  setsid nohup node --disable-warning=ExperimentalWarning dist-server/index.js > /tmp/pos-erp.log 2>&1 < /dev/null &
fi
for i in $(seq 1 30); do curl -sf http://127.0.0.1:4000/api/health >/dev/null && break; sleep 1; done
for i in 1 2 3 4 5; do
  gh codespace ports visibility 4000:public -c "$CODESPACE_NAME" >/dev/null 2>&1 && break
  sleep 3
done
echo ""
echo "POS & ERP is running. Public link:"
echo "  https://${CODESPACE_NAME}-4000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
echo "Sign in: owner@demo.pk / Demo@12345"
