#!/usr/bin/env bash
# Starts the app inside a GitHub Codespace and makes port 4000 public,
# so https://<codespace-name>-4000.app.github.dev works for anyone with the link.
cd "$(dirname "$0")/.."

if [ ! -x node_modules/.bin/vite ] || [ ! -d node_modules/express ]; then
  echo "Installing packages (first time only, 1-3 minutes)..."
  npm ci --include=dev --no-audit --no-fund || { echo "ERROR: package install failed. Send the lines above for help."; exit 1; }
fi
if [ ! -f dist-server/index.js ] || [ ! -f dist/index.html ]; then
  echo "Building the app..."
  npm run build || { echo "ERROR: build failed. Send the lines above for help."; exit 1; }
fi

if ! curl -sf http://127.0.0.1:4000/api/health >/dev/null; then
  echo "Starting the app..."
  setsid nohup node --disable-warning=ExperimentalWarning dist-server/index.js > /tmp/pos-erp.log 2>&1 < /dev/null &
fi
ok=0
for i in $(seq 1 40); do curl -sf http://127.0.0.1:4000/api/health >/dev/null && { ok=1; break; }; sleep 1; done
if [ "$ok" != 1 ]; then
  echo "ERROR: the app did not start. Last lines of its log:"
  tail -n 30 /tmp/pos-erp.log
  exit 1
fi

for i in 1 2 3 4 5; do
  gh codespace ports visibility 4000:public -c "$CODESPACE_NAME" >/dev/null 2>&1 && break
  sleep 3
done
echo ""
echo "POS & ERP is running. Public link:"
echo "  https://${CODESPACE_NAME}-4000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
echo "Sign in: owner@demo.pk / Demo@12345"
echo "If the link asks for a GitHub sign-in: PORTS tab > right-click 4000 > Port Visibility > Public."
