#!/usr/bin/env bash
# Deploy dist/worker.js to the live "oncall-calculator" Worker through the Cloudflare API.
# Keeps every existing secret (SERPAPI_KEY, SERPER_KEY, ACCESS_PIN, ...) and binds the
# PROSPECTS KV storage. Backs up the live code first and checks the site afterwards.
# Needs: ~/.cf/token (API token), ~/.cf/account (account ID), ~/.cf/kv_id (KV namespace ID).
set -euo pipefail
cd "$(dirname "$0")"
T=$(cat ~/.cf/token); A=$(cat ~/.cf/account); KV=$(cat ~/.cf/kv_id)
NAME=${WORKER_NAME:-oncall-calculator}
API="https://api.cloudflare.com/client/v4/accounts/$A/workers/scripts/$NAME"

node build.mjs >/dev/null
test -s dist/worker.js

mkdir -p ~/.cf/backup
STAMP=$(date +%Y%m%d-%H%M%S)
curl -sf -H "Authorization: Bearer $T" "$API/content/v2" -o ~/.cf/backup/$NAME-$STAMP.js
echo "backup: ~/.cf/backup/$NAME-$STAMP.js ($(wc -c < ~/.cf/backup/$NAME-$STAMP.js) bytes)"

META=$(cat <<JSON
{"main_module":"worker.js","compatibility_date":"2026-12-02",
 "bindings":[{"type":"kv_namespace","name":"PROSPECTS","namespace_id":"$KV"}],
 "keep_bindings":["secret_text","secret_key"]}
JSON
)
OUT=$(curl -s -X PUT -H "Authorization: Bearer $T" "$API" \
  -F "metadata=$META;type=application/json" \
  -F "worker.js=@dist/worker.js;type=application/javascript+module")
echo "$OUT" | python3 -c "import sys,json;j=json.load(sys.stdin);print('deploy:',j.get('success'),j.get('errors') or '');sys.exit(0 if j.get('success') else 1)"

# Confirm the secrets and storage are all bound.
curl -s -H "Authorization: Bearer $T" "$API/settings" | python3 -c "
import sys,json;b=json.load(sys.stdin)['result']['bindings']
names={x['name']:x['type'] for x in b};print('bindings:',names)
need=['SERPAPI_KEY','PROSPECTS'];missing=[n for n in need if n not in names]
sys.exit('MISSING '+str(missing) if missing else 0)"

SUB=$(curl -s -H "Authorization: Bearer $T" "https://api.cloudflare.com/client/v4/accounts/$A/workers/subdomain" | python3 -c "import sys,json;print(json.load(sys.stdin)['result']['subdomain'])")
URL="https://$NAME.$SUB.workers.dev"
for i in 1 2 3 4 5; do
  H=$(curl -s "$URL/api/health" || true)
  if echo "$H" | grep -q '"ok":true'; then echo "live: $URL"; echo "health: $H"; exit 0; fi
  sleep 3
done
echo "health check failed: $H"; exit 1
