#!/bin/bash
# Run the same five-browser test with either the pre-fix server or the working tree.
set -eu
cd "$(dirname "$0")/../../client"
out="../artifacts/AV-001"
tmp=$(mktemp -d)
trap 'rm -f "$tmp/server.js" "$tmp/gameLogic.js" "$tmp/gameManager.js" "$tmp/config.mjs"; rmdir "$tmp"' EXIT
case "$1" in
  before)
    for file in server.js gameLogic.js gameManager.js; do
      git show "977eece:server/$file" > "$tmp/$file"
    done
    entry="$tmp/server.js" ;;
  after) entry="../server/server.js" ;;
  *) exit 2 ;;
esac
export NODE_PATH="$PWD/../server/node_modules"
cat > "$tmp/config.mjs" <<CONFIG
import config from '$PWD/playwright.config.js';
config.use.baseURL = config.webServer[1].url = 'http://127.0.0.1:5188';
config.webServer[1].command = config.webServer[1].command.replace('5179', '5188');
config.webServer[1].env.SOCKET_PROXY_TARGET = 'http://127.0.0.1:3188';
config.webServer[0].url = 'http://127.0.0.1:3188/health';
config.webServer[0].env.PORT = '3188';
config.testDir = '$PWD/e2e';
config.webServer[0].command = 'node "$entry"';
for (const service of config.webServer) service.cwd = '$PWD';
export default config;
CONFIG
export FORCE_COLOR=0 REPORT_PUBLIC_FIELDS=1
unset NO_COLOR
node_modules/.bin/playwright test --config "$tmp/config.mjs" --output test-results/AV-001-"$1" --trace off --reporter list -g 'five players keep private roles' > "$out/$1.txt" 2>&1
