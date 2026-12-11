#!/usr/bin/env bash
set -a; . ./.env; set +a
R=$(curl -s -H "x-cg-pro-api-key: $COINGECKO_API_KEY" "https://pro-api.coingecko.com/api/v3/onchain/networks/solana/new_pools?page=1")
L=$(echo "$R" | jq -r '.data[].relationships.base_token.data.id | sub("solana_";"")' 2>/dev/null | paste -sd, -)
[ -z "$L" ] && { echo "watchlist empty, API said: $(echo "$R" | head -c 300)" >&2; exit 1; }
echo "$L"
