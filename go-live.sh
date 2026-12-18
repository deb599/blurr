#!/usr/bin/env bash
# Blurr: put the live app on your Confluence site.
# Run from Terminal:  bash go-live.sh
# You type your Atlassian login into Terminal yourself. Never paste it into a chat.
set -e
cd "$(dirname "$0")"

say() { printf '\n\033[1m%s\033[0m\n' "$1"; }

say "1/7  Checking Node"
if ! command -v node >/dev/null; then
  echo "Node is missing. Install Node 22 (LTS) from https://nodejs.org, then run this again."
  exit 1
fi
node -v

say "2/7  Checking the Forge CLI"
if ! command -v forge >/dev/null; then
  npm install -g @forge/cli
fi
forge --version

say "3/7  Logging in to Atlassian (only the first time)"
if ! forge whoami >/dev/null 2>&1; then
  echo "Make an API token at https://id.atlassian.com/manage/api-tokens, then paste it here when asked."
  forge login
fi
forge whoami

say "4/7  Installing, testing and building"
npm install
npm test
npm run build:ui

say "5/7  Registering the app (only the first time)"
if grep -q "REPLACE-WITH-forge-register" manifest.yml; then
  echo "When asked for a name, type: Blurr"
  forge register
fi

say "6/7  Checking and deploying"
forge lint
forge deploy -e development --non-interactive

say "7/7  Installing on your Confluence site"
read -r -p "Your site, e.g. yourname.atlassian.net: " SITE
if forge install list -e development 2>/dev/null | grep -q "$SITE"; then
  forge install -e development --site "$SITE" --product confluence --upgrade --non-interactive --confirm-scopes
else
  forge install -e development --site "$SITE" --product confluence --non-interactive --confirm-scopes
fi

say "Done. Open https://$SITE/wiki, then Apps → Blurr → Load the demo."
echo "To let judges install it: developer.atlassian.com/console/myapps → Blurr → Distribution → Enable sharing, and copy the link."
