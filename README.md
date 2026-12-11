# Portcullis

Autonomous bodyguard agent for Solana long-tail holdings. Built for Long Tail (CoinGecko API x Superteam), AI Agents track. All code written from 1 Dec 2026.

## How CoinGecko API is used
| Signal | Endpoint | Tier |
|---|---|---|
| Liquidity, volume, pool age, pool price | `/onchain/networks/solana/tokens/{mint}/pools` | verify |
| Holder concentration, authorities | `/onchain/networks/solana/tokens/{mint}/info` | verify |
| Market price | `/simple/token_price/solana` | verify |

Every figure in an incident note links to the call that produced it. Market data provided by CoinGecko API.

## How Solana is used
TODO: wallet monitoring, Jupiter exit swap, memo receipt.

## Setup
```
cp .env.example .env   # add your key, never commit it
npm install
npm test
npm run watch
```

## Demo replay
TODO: link the recorded real event in `fixtures/`. The replay is labelled as a replay; detection and swap are real.
