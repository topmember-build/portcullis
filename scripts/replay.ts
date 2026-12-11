import { readFileSync } from "node:fs";
import { evaluate } from "../src/engine.ts";
import { DEFAULT_POLICY } from "../src/types.ts";
import type { Snapshot } from "../src/types.ts";

const [mint, delay = "0"] = process.argv.slice(2);
const rows: Snapshot[] = readFileSync(process.env.REC ?? "fixtures/recording.jsonl", "utf8")
  .split("\n").filter(Boolean)
  .map((l) => JSON.parse(l).s)
  .map((s) => ({ ...s, isHoneypot: s.isHoneypot ?? null }))
  .sort((a, b) => a.at - b.at);

// Dedupe: the recorder ran as several processes at times, so drop near-duplicate ticks.
const byMint = new Map<string, Snapshot[]>();
for (const s of rows) {
  const list = byMint.get(s.mint) ?? [];
  const prev = list[list.length - 1];
  if (!prev || s.at - prev.at >= 25_000) list.push(s);
  byMint.set(s.mint, list);
}

if (!mint) {
  // Candidate finder: tokens whose liquidity fell >= 30% between ticks from a meaningful peak.
  const out: any[] = [];
  for (const [m, list] of byMint) {
    let peak = 0;
    list.forEach((s, i) => {
      peak = Math.max(peak, s.liquidityUsd);
      const p = list[i - 1];
      if (p && p.liquidityUsd > 1500 && (p.liquidityUsd - s.liquidityUsd) / p.liquidityUsd >= 0.3)
        out.push({ symbol: s.symbol, mint: m, ticks: list.length, peakLiq: Math.round(peak), before: Math.round(p.liquidityUsd), after: Math.round(s.liquidityUsd) });
    });
  }
  console.table(out.sort((a, b) => b.before - a.before));
  process.exit(0);
}

const list = byMint.get(mint);
if (!list) throw new Error("mint not in recording");
console.log(`REPLAY (recorded from live CoinGecko API data; verdicts recomputed by the real engine)\n`);
let prev: Snapshot | null = null;
for (const s of list) {
  const r = evaluate(s, prev, DEFAULT_POLICY, 100);
  const t = new Date(s.at).toISOString().slice(11, 19);
  console.log(`${t}  ${r.verdict.padEnd(6)} ${s.symbol}  liq $${Math.round(s.liquidityUsd)}  ${r.evidence.filter((e) => e.severity === 2).map((e) => e.signal).join(",")}`);
  prev = s;
  await new Promise((res) => setTimeout(res, Number(delay)));
}