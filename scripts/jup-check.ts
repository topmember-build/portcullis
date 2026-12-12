// Usage: node --env-file=.env scripts/jup-check.ts > /tmp/jup.log 2>&1; cat /tmp/jup.log
// For every token in the recording whose liquidity fell by half or more from a meaningful peak,
// ask Jupiter (mainnet) what a $100 position would fetch right now, sized at the last healthy pool price.
import { readFileSync } from "node:fs";
import { quoteExit } from "../src/exit.ts";

const POSITION_USD = 100;
const rows = readFileSync(process.env.REC ?? "fixtures/recording.jsonl", "utf8")
  .split("\n").filter(Boolean).map((l) => JSON.parse(l).s)
  .sort((a: any, b: any) => a.at - b.at);

const byMint = new Map<string, any[]>();
for (const s of rows) byMint.set(s.mint, [...(byMint.get(s.mint) ?? []), s]);

const out: any[] = [];
for (const [mint, list] of byMint) {
  const peak = Math.max(...list.map((s) => s.liquidityUsd));
  const lastSnap = list[list.length - 1];
  if (peak < 1500 || lastSnap.liquidityUsd > peak * 0.5) continue;
  const healthy = list.reduce((a, b) => (b.liquidityUsd > a.liquidityUsd ? b : a));
  if (!healthy || !(healthy.poolPriceUsd > 0)) continue;
  const decimals = lastSnap.decimals ?? healthy.decimals ?? 6;
  const tokens = POSITION_USD / healthy.poolPriceUsd;
  const raw = BigInt(Math.floor(tokens * 10 ** decimals)).toString();
  const q = await quoteExit(mint, raw);
  const realised = q.found ? ((q.outUsd ?? 0) / POSITION_USD) * 100 : 0;
  out.push({
    symbol: lastSnap.symbol,
    mint,
    peakLiq: Math.round(peak),
    nowLiq: Math.round(lastSnap.liquidityUsd),
    jupiter: q.kind,
    fetchUsd: q.found ? Number((q.outUsd ?? 0).toFixed(2)) : 0,
    realisedPct: Number(realised.toFixed(1)),
    reading: q.kind === "untradable" || q.kind === "error" ? "UNVERIFIED" : realised < 50 ? "RUGGED" : "STILL EXITABLE",
  });
  await new Promise((r) => setTimeout(r, 400));
}
console.table(out.sort((a, b) => b.peakLiq - a.peakLiq));
