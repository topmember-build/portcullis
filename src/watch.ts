import { appendFileSync } from "node:fs";
import { getSnapshot } from "./coingecko.ts";
import { quoteExit, sendReceipt } from "./exit.ts";
import { evaluate } from "./engine.ts";
import { notify } from "./telegram.ts";
import { DEFAULT_POLICY } from "./types.ts";
import type { Result, Snapshot } from "./types.ts";

const WATCHLIST = (process.env.WATCHLIST ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const POSITION_USD = Number(process.env.POSITION_USD ?? 100);
const DRY_RUN = process.env.DRY_RUN !== "false";
const RECORD = process.env.RECORD === "true";
const DECIMALS = Number(process.env.EXIT_DECIMALS ?? 6); // fallback if CoinGecko has no decimals
const MIN_REALISED_PCT = Number(process.env.EXIT_MIN_REALISED_PCT ?? 50);
const INTERVAL_MS = 30_000;

const last = new Map<string, Snapshot>();
const acted = new Set<string>();

function note(s: Snapshot, r: Result, extra: string): string {
  const lines = r.evidence
    .filter((e) => e.severity > 0)
    .map((e) => `- ${e.signal}: ${e.value} (${e.source ?? "no source"})`);
  return `${r.verdict} ${s.symbol} (${s.mint})\n${lines.join("\n")}\n${extra}\nData: CoinGecko API`;
}

async function handleBlock(s: Snapshot, prev: Snapshot | null, r: Result): Promise<void> {
  // Size the sale from the last healthy price, then ask Jupiter what the position would really fetch.
  const refPrice = (prev ?? s).poolPriceUsd;
  const tokens = POSITION_USD / refPrice;
  const raw = BigInt(Math.floor(tokens * 10 ** (s.decimals ?? DECIMALS))).toString();
  const route = await quoteExit(s.mint, raw);
  const realisedPct = route.found ? ((route.outUsd ?? 0) / POSITION_USD) * 100 : 0;

  let label = "UNVERIFIED";
  if (route.kind === "noroute" || (route.found && realisedPct < MIN_REALISED_PCT)) label = "RUGGED";
  else if (route.found) label = "EXITABLE";

  const extra = `Exit check (Jupiter, mainnet): ${route.note}; $${POSITION_USD} position would fetch $${(route.outUsd ?? 0).toFixed(4)} (${realisedPct.toFixed(1)}%) => ${label}`;
  const text = note(s, r, extra);
  console.log(text);
  if (label !== "UNVERIFIED") await notify(text);

  if (label !== "RUGGED") {
    console.log(`[skip] ${s.symbol}: ${label}, no exit`);
    return;
  }
  console.log(`[exit] ${DRY_RUN ? "DRY RUN " : ""}${s.symbol}: ${label}`);
  if (DRY_RUN) return;

  const sig = await sendReceipt(text, label);
  const url = `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
  console.log(`[receipt] ${url}`);
  await notify(`Receipt (devnet): ${url}`);
}

async function tick() {
  for (const mint of WATCHLIST) {
    try {
      const s = await getSnapshot(mint);
      const prev = last.get(mint) ?? null;
      const r = evaluate(s, prev, DEFAULT_POLICY, POSITION_USD);
      last.set(mint, s);
      if (RECORD) appendFileSync("fixtures/recording.jsonl", JSON.stringify({ s, r }) + "\n");
      if (r.verdict === "BLOCK" && !acted.has(mint)) {
        acted.add(mint);
        await handleBlock(s, prev, r);
      } else if (r.verdict !== "BLOCK") {
        console.log(`${r.verdict} ${s.symbol} safe size $${r.maxSafeUsd}`);
      }
    } catch (e) {
      console.error(`[${mint}]`, (e as Error).message);
    }
  }
}

if (!WATCHLIST.length) throw new Error("Set WATCHLIST in .env");
await tick();
setInterval(tick, INTERVAL_MS);