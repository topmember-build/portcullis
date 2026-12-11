# Portcullis

**An autonomous agent that watches long-tail Solana tokens, notices when the exit door is closing, checks whether you can actually get out, and leaves a signed receipt.**

Built for the **Long Tail hackathon** (CoinGecko API x Superteam), **AI Agents track**.

> Market data provided by [CoinGecko API](https://www.coingecko.com/en/api).

- Demo video: TODO (link, 3 minutes max)
- Landing page: TODO
- Built by: TODO (names and X handles)

## The problem

Anyone holding long-tail Solana tokens is exposed to a failure that happens in minutes: the liquidity pool is emptied, the price on screen barely moves, and by the time you look the exit is gone. Dashboards show you the chart. They do not tell you whether you could sell right now, and they cannot act while you sleep.

## What Portcullis does

Every 30 seconds, for each token on a watchlist, the agent:

1. **Reads live market and onchain data from CoinGecko** (pool liquidity, volume, pool age, holder concentration, token authorities, honeypot flag).
2. **Scores seven signals** and returns `ALLOW`, `REDUCE` or `BLOCK`, plus a maximum safe order size.
3. **On `BLOCK`, checks the exit.** It asks Jupiter (mainnet, read-only) what a position-sized sale would actually fetch right now, and classifies the event:
   - `RUGGED`: no route, or the position would realise less than 50% of its value
   - `MIGRATED`: liquidity moved but the token still trades at a sane value (no panic exit)
   - `UNVERIFIED`: Jupiter does not index the token, so the agent logs and does nothing
4. **On `RUGGED`, acts.** It signs a Solana transaction carrying a hash of the incident note and the classification, and posts the note to Telegram. Every figure in the note links to the CoinGecko call that produced it.

The point of step 3 is to separate a real exit-door-closing from a harmless pool migration, which simple "liquidity went to zero" detectors confuse.

## Demo

A real event, recorded by the agent from live CoinGecko data on 11 Dec 2026: a token whose only pool held about $27k of liquidity at 10:39 UTC and $0.01 at 10:40 UTC.

- The recording is in `fixtures/demo-liquidity-pull.jsonl`. `scripts/replay.ts` replays it **through the real engine**, so verdicts are recomputed, not stored.
- The Jupiter check and the Solana receipt in the demo are **live at recording time**, not part of the replay.

```bash
node scripts/replay.ts HvZeq5kRZpqnDXtkyhV8qzsUYBsmJ9d51jqHYF3fT6Bk 800
```

(Use `REC=fixtures/demo-liquidity-pull.jsonl` to replay only the demo file.)

Screenshots:

| Incident note in Telegram | Signed receipt on Solana devnet |
|---|---|
| TODO `docs/telegram-note.png` | TODO `docs/receipt.png` |

Example receipt: https://explorer.solana.com/tx/2nsShBLtV5pKwAaPCND1jNpo9yxMDaBMUQyAV8CgBWYEDFdBKruHVQeoY8uZq76tQbTzfmrHwUoNAoN2banzWDq5?cluster=devnet

## How CoinGecko API is used

CoinGecko is the product's only source of market truth, and every number in an incident note is traceable to the call that produced it.

| Signal | Endpoint | Fields used |
|---|---|---|
| Liquidity depth and drop, volume to liquidity, pool age, pool price | `GET /onchain/networks/solana/tokens/{mint}/pools` | `reserve_in_usd`, `volume_usd.h24`, `pool_created_at`, `base_token_price_usd` |
| Holder concentration, mint and freeze authority, honeypot flag, symbol, decimals | `GET /onchain/networks/solana/tokens/{mint}/info` | `holders.distribution_percentage`, `mint_authority`, `freeze_authority`, `is_honeypot`, `symbol`, `decimals` |
| Price divergence vs CoinGecko market price | `GET /simple/token_price/solana` | `usd` (only for tokens CoinGecko lists) |
| Watchlist discovery (newest pools) | `GET /onchain/networks/solana/new_pools` | pool base token ids (`scripts/watchlist.sh`) |

The seven signals: liquidity depth (price impact of the order), liquidity change since the last tick, holder concentration, pool-vs-market price divergence, volume-to-liquidity ratio, pool age, token authorities, plus a honeypot flag.

## How Solana is used

- **Agent wallet:** a dedicated keypair signs transactions. Its secret lives only in `.env`.
- **Signed receipts:** for each `RUGGED` event the agent sends a transaction to the **Memo program** carrying `portcullis:v1:<sha256 of the incident note>:RUGGED`. Anyone can later hash the published note and verify it matches the onchain record.
- **Route check:** the exit check quotes Jupiter on mainnet (read-only, no funds).

**Honest scope:** execution is on **Solana devnet**. Jupiter has no devnet liquidity, so the agent does not swap; it checks the mainnet route and records the decision onchain. Positions are **simulated at $100 per token**. The architecture puts the swap behind the same `RUGGED` branch, so a mainnet swap is a drop-in extension, but it is not built or claimed here.

## Architecture

```
CoinGecko API --> getSnapshot() --> evaluate()  --> BLOCK?
 (pools, info,    src/coingecko.ts   src/engine.ts      |
  market price)                                         v
                                          quoteExit() (Jupiter, mainnet quote)
                                          src/exit.ts   |
                                                        v
                              classify: RUGGED / MIGRATED / UNVERIFIED
                                                        |
                                    RUGGED: sendReceipt() (devnet memo)
                                            notify()      (Telegram)
```

| File | Role |
|---|---|
| `src/engine.ts` | Signal scoring and verdict, maximum safe order size |
| `src/coingecko.ts` | CoinGecko client, snapshot builder |
| `src/exit.ts` | Jupiter route check, Solana memo receipt |
| `src/watch.ts` | The 30-second agent loop, classification, once-per-token action |
| `src/telegram.ts` | Incident notes to Telegram |
| `scripts/replay.ts` | Replays recorded CoinGecko snapshots through the engine |
| `src/mcp.ts` | Experimental MCP wrapper around the same check; not part of the demo |

## Run it

Requires Node 22.18+ (runs TypeScript directly).

```bash
npm install
cp .env.example .env        # add your CoinGecko key; never commit it
npm test                    # engine unit tests (synthetic fixtures)
```

Replay the recorded event (no keys needed beyond the repo files):

```bash
REC=fixtures/demo-liquidity-pull.jsonl node scripts/replay.ts HvZeq5kRZpqnDXtkyhV8qzsUYBsmJ9d51jqHYF3fT6Bk 800
```

Run the live agent, dry run first (quotes the route, sends no transaction):

```bash
export WATCHLIST=$(./scripts/watchlist.sh)   # newest Solana pools
DRY_RUN=true node --env-file=.env src/watch.ts
```

Go live (needs a devnet-funded agent wallet):

```bash
node scripts/gen-wallet.mjs                  # writes AGENT_SECRET_KEY to .env, prints the public address
# fund that address with free devnet SOL at https://faucet.solana.com
DRY_RUN=false TELEGRAM_NOTIFY=true node --env-file=.env src/watch.ts
```

Environment variables are listed in `.env.example`. No real keys are committed.

## Limits and what is not claimed

- **Simulated positions.** The watchlist is newly created pools; the agent is not holding them.
- **Devnet execution.** Receipts are real signed transactions on devnet; there is no mainnet swap.
- **The replay is recorded data.** Verdicts are recomputed from stored CoinGecko snapshots by the real engine, but the detection moment itself is not live in the video.
- **The exit check is an approximation.** It sizes the sale from the last healthy pool price and compares Jupiter's output to the position value. A legitimately thin pool can classify as `RUGGED` because the position cannot be sold, which is the intended meaning, not a claim about anyone's intent.
- **`MIGRATED` classification is implemented but exercised less than `RUGGED`.** TODO: update after the migration-scene check.
- **Unit tests use synthetic fixtures** and say so in the test file.

## Built during the hackathon

All code in this repository was written from 1 Dec 2026 onward, in this repo, for this hackathon. No code was carried over from other projects.

## Tech

TypeScript on Node, `@solana/web3.js` 1.x, `@solana/spl-memo`, CoinGecko API, Jupiter quote API, Telegram Bot API.
