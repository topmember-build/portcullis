
# Portcullis

**An autonomous agent that watches long-tail Solana tokens, notices when the exit door is closing, checks whether a position could actually be sold, and leaves a signed receipt.**

Built for the **Long Tail hackathon** (CoinGecko API x Superteam), **AI Agents track**.

> Market data provided by [CoinGecko API](https://www.coingecko.com/en/api).

- Demo video: TODO
- Landing page: TODO
- Team: TODO

## The problem

Holding long-tail Solana tokens carries a failure that happens in minutes: the liquidity pool is emptied, and by the time you look at a chart the exit is gone. Dashboards show prices. They do not tell you whether you could sell right now, and they cannot act while you sleep.

## What Portcullis does

Every 30 seconds, for each token on a watchlist, the agent:

1. **Reads live data from CoinGecko**: pool liquidity, volume, pool age, holder concentration, token authorities, honeypot flag, and CoinGecko's market price where the token is listed.
2. **Runs eight checks** and returns `ALLOW`, `REDUCE` or `BLOCK`, plus a maximum safe order size.
3. **On `BLOCK`, checks the exit.** It asks Jupiter (mainnet, read-only quote) what a position-sized sale would fetch right now, sized at the last healthy pool price, and classifies the event:
   - `RUGGED`: no route, or the position would realise less than 50% of its value
   - `EXITABLE`: liquidity dropped, but the position could still be sold at a sane value, so the agent does not panic-exit
   - `UNVERIFIED`: Jupiter does not index the token, so the agent logs and does nothing
4. **On `RUGGED`, acts.** It signs a Solana transaction carrying a hash of the incident note and the classification, and posts the note to Telegram. Every figure in the note links to the CoinGecko call that produced it.

Step 3 exists because "liquidity fell" is not the same as "you can't get out". The agent decides by what the exit would actually fetch.

### The checks

| Check | Reads | Counts as danger when |
|---|---|---|
| Liquidity depth | pool reserve vs order size | the pool is effectively empty (otherwise a too-large order gives `REDUCE` with a max safe size) |
| Liquidity drop | reserve vs previous tick | down 30% or more in one tick |
| Holder concentration | top-10 holder share | 60% or more |
| Price divergence | pool price vs CoinGecko market price | 15% or more gap |
| Volume to liquidity | 24h volume / reserve | 30x or more |
| Honeypot flag | CoinGecko token info | flagged |
| Pool age | pool creation time | caution only (under 24h) |
| Token authorities | mint and freeze authority | caution only (still active) |

`BLOCK` needs at least one danger. `REDUCE` is two or more cautions, or an order above the safe size.

## Demo

### The recorded event

A real event, recorded by the agent from live CoinGecko data on 11 Dec 2026. At 10:39:31 UTC (Solana block 480171899) one wallet removed all liquidity from the token's only pool in a single transaction ([signature](https://solscan.io/tx/5peZWQNhKgKoi3A4RLXL3W9anyh2r7KWejgbMJFKq4byu1FkPe3J8tFSZRwQ9tFpVn1cpC3ePRQJXMH2W6HyBs6A)): about 271.8 WSOL and 695M tokens, from pool `8BSUc7CCzQxhcz7YcCkLcZMdD9tJ42bb1XpSBJWVAwMk`.

- Portcullis's last snapshot before it (10:39:07) showed **$27,452** of liquidity.
- Its first snapshot after it (10:40:04) showed **$0.01**, 33 seconds after the transaction. That figure is one cycle time, not a speed guarantee.
- A few cents remained because another wallet added a dust position moments later and removed it at 12:13 UTC.

![Pool activity on Solscan](docs/solscan-removal.png)

The recording is `fixtures/demo-liquidity-pull.jsonl`. `scripts/replay.ts` replays it **through the real engine**, so verdicts are recomputed, not stored.

### What is live in the demo

- The Jupiter exit check and the signed Solana receipt are **live at recording time**.
- The detection moment is **replayed** from the recording and labelled as a replay.

| Incident note in Telegram | Signed receipt on Solana devnet |
|---|---|
| ![Telegram note](docs/telegram-note.png) | ![Receipt](docs/receipt.png) |

Example receipt: https://explorer.solana.com/tx/2nsShBLtV5pKwAaPCND1jNpo9yxMDaBMUQyAV8CgBWYEDFdBKruHVQeoY8uZq76tQbTzfmrHwUoNAoN2banzWDq5?cluster=devnet

### One overnight run

Over 20 hours of recording, Portcullis tracked 189 newly created Solana pools. Of those that reached at least $1,500 of liquidity, 8 ended at or near $0 in the tracked pool, and for each of them Jupiter showed no route or a fill worth under 1% of a $100 position. Other pools lost most of their value through heavy selling (one lost 89% of its price in under two minutes), where an exit still existed but at a fraction of the pre-event value. These counts come from `fixtures/recording.jsonl` and `scripts/jup-check.ts`.

## How CoinGecko API is used

CoinGecko is the only source of market truth, and every number in an incident note links to the call that produced it.

| Used for | Endpoint | Fields |
|---|---|---|
| Liquidity depth and drop, volume to liquidity, pool age, pool price | `GET /onchain/networks/solana/tokens/{mint}/pools` | `reserve_in_usd`, `volume_usd.h24`, `pool_created_at`, `base_token_price_usd` |
| Holders, authorities, honeypot flag, symbol, decimals | `GET /onchain/networks/solana/tokens/{mint}/info` | `holders.distribution_percentage`, `mint_authority`, `freeze_authority`, `is_honeypot`, `symbol`, `decimals` |
| Price divergence against the market price | `GET /simple/token_price/solana` | `usd` (only for tokens CoinGecko lists) |
| Watchlist discovery (newest pools) | `GET /onchain/networks/solana/new_pools` | base token ids (`scripts/watchlist.sh`) |

## How Solana is used

- **Agent wallet:** a dedicated keypair signs transactions. Its secret lives only in `.env`.
- **Signed receipts:** for each `RUGGED` event the agent sends a transaction to the **Memo program** with `portcullis:v1:<sha256 of the incident note>:RUGGED`. Anyone can hash the published note and check it against the onchain record.
- **Onchain data:** all signals come from CoinGecko's Solana onchain endpoints.
- **Route check:** a read-only Jupiter quote on mainnet.

**Honest scope.** Execution is on **Solana devnet**. Jupiter has no devnet liquidity, so the agent does not swap: it checks the mainnet route and records its decision onchain. Positions are **simulated at $100 per token**. A mainnet swap would sit behind the same `RUGGED` branch, but it is not built and not claimed here.

## Architecture

```
CoinGecko API --> getSnapshot() --> evaluate() --> BLOCK?
 (pools, info,    src/coingecko.ts   src/engine.ts      |
  market price)                                         v
                                        quoteExit()  (Jupiter, mainnet quote)
                                        src/exit.ts     |
                                                        v
                              classify: RUGGED / EXITABLE / UNVERIFIED
                                                        |
                              RUGGED:  sendReceipt()  (devnet memo)
                                       notify()       (Telegram)
```

| File | Role |
|---|---|
| `src/engine.ts` | The checks, the verdict, the maximum safe order size |
| `src/coingecko.ts` | CoinGecko client and snapshot builder |
| `src/exit.ts` | Jupiter route check and Solana memo receipt |
| `src/watch.ts` | The 30-second agent loop, classification, one action per token |
| `src/telegram.ts` | Incident notes to Telegram |
| `scripts/replay.ts` | Replays recorded snapshots through the engine |
| `scripts/jup-check.ts` | Checks recorded collapse candidates against Jupiter |
| `scripts/gen-wallet.mjs` | Creates the agent wallet and writes its secret to `.env` |
| `scripts/watchlist.sh` | Builds a watchlist from the newest Solana pools |
| `src/mcp.ts` | Experimental MCP wrapper around the same check; untested, not part of the demo |

## Run it

Requires Node 22.18 or newer (runs TypeScript directly).

```bash
npm install
cp .env.example .env     # add your CoinGecko key; never commit it
npm test                 # engine unit tests (synthetic fixtures)
```

Replay the recorded event (needs no keys):

```bash
REC=fixtures/demo-liquidity-pull.jsonl node scripts/replay.ts HvZeq5kRZpqnDXtkyhV8qzsUYBsmJ9d51jqHYF3fT6Bk 800
```

Run the live agent in dry-run mode (quotes the route, sends no transaction):

```bash
export WATCHLIST=$(./scripts/watchlist.sh)
DRY_RUN=true node --env-file=.env src/watch.ts
```

Send real devnet receipts and Telegram notes:

```bash
node scripts/gen-wallet.mjs      # writes AGENT_SECRET_KEY to .env, prints the public address
# fund that address with free devnet SOL at https://faucet.solana.com
DRY_RUN=false TELEGRAM_NOTIFY=true node --env-file=.env src/watch.ts
```

Record snapshots for later replay with `RECORD=true`. If Telegram requests fail in your environment, try `NODE_OPTIONS=--dns-result-order=ipv4first`.

See `.env.example` for every variable. No real keys are committed.

## Limits and what is not claimed

- **Simulated positions.** The watchlist is newly created pools; the agent holds none of them.
- **Devnet execution.** Receipts are real signed transactions on devnet. There is no mainnet swap.
- **The replay is recorded data.** Verdicts are recomputed by the real engine from stored CoinGecko snapshots, but the detection moment in the video is not live.
- **The exit check is an approximation.** It sizes the sale from the last healthy pool price and compares Jupiter's output to the position value. A thin pool where a position cannot be sold reads `RUGGED` even when nobody pulled liquidity, and a sell-off that crushes the price while an exit still exists can read `RUGGED` too. The label describes exit value, not intent.
- **`EXITABLE` is implemented but not yet seen on a recorded event.** It is covered by unit tests only.
- **Time to detection is bounded by the polling cycle** (30 seconds per pass, longer for large watchlists).
- **Unit tests use synthetic fixtures** and say so in the test file.

## Built during the hackathon

All code in this repository was written from 1 Dec 2026 onward, in this repo, for this hackathon.

## Tech

TypeScript on Node, `@solana/web3.js` 1.x, `@solana/spl-memo`, CoinGecko API, Jupiter quote API, Telegram Bot API.
