import { appendFileSync } from "node:fs";
import { getSnapshot } from "./coingecko.ts";
import { quoteExit, sendReceipt } from "./exit.ts";
import { evaluate } from "./engine.ts";
import { DEFAULT_POLICY } from "./types.ts";
import type { Result, Snapshot } from "./types.ts";

const WATCHLIST = (process.env.WATCHLIST ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const POSITION_USD = Number(process.env.POSITION_USD ?? 100);
const DRY_RUN = process.env.DRY_RUN !== "false";
const RECORD = process.env.RECORD === "true";
const INTERVAL_MS = 30_000;

const last = new Map<string, Snapshot>();
const acted = new Set<string>();

function note(s: Snapshot, r: Result): string {
  const lines = r.evidence.filter((e) => e.severity > 0).map((e) => `- ${e.signal}: ${e.value} (${e.source ?? "no source"})`);
  return `${r.verdict} ${s.symbol} (${s.mint})\n${lines.join("\n")}\nData: CoinGecko API`;
}

async function exitPosition(s: Snapshot, text: string): Promise<void> {
  const route = await quoteExit(s.mint, process.env.EXIT_RAW_AMOUNT ?? "1000000");
  console.log(`[exit] ${DRY_RUN ? "DRY RUN " : ""}${s.symbol}: ${route.note}`);
  if (DRY_RUN) return;
  const sig = await sendReceipt(text, route);
  console.log(`[receipt] https://explorer.solana.com/tx/${sig}?cluster=devnet`);
}

async function tick() {
  for (const mint of WATCHLIST) {
    try {
      const s = await getSnapshot(mint);
      const r = evaluate(s, last.get(mint) ?? null, DEFAULT_POLICY, POSITION_USD);
      last.set(mint, s);
      if (RECORD) appendFileSync("fixtures/recording.jsonl", JSON.stringify({ s, r }) + "\n");
      if (r.verdict === "BLOCK" && !acted.has(mint)) {
        acted.add(mint);
        const text = note(s, r);
        console.log(text);
        await exitPosition(s, text);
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