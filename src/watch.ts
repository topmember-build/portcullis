import { appendFileSync } from "node:fs";
import { getSnapshot } from "./coingecko.ts";
import { quoteExit, sendReceipt } from "./exit.ts";
import type { RouteResult } from "./exit.ts";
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

const LABELS: Record<string, string> = {
  liquidity_depth: "Liquidity depth",
  liquidity_drop: "Liquidity change",
  holder_concentration: "Holder concentration",
  price_divergence: "Price vs market",
  volume_to_liquidity: "Volume / liquidity",
  pool_age: "Pool age",
  authorities: "Token authorities",
  honeypot: "Honeypot flag",
};
const DOT: Record<string, string> = { RUGGED: "🔴", EXITABLE: "🟡", UNVERIFIED: "⚪" };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const short = (m: string) => `${m.slice(0, 4)}…${m.slice(-4)}`;

// Canonical record: this exact text is what gets hashed into the onchain receipt.
function canonicalNote(s: Snapshot, r: Result, extra: string): string {
  const lines = r.evidence
    .filter((e) => e.severity > 0)
    .map((e) => `- ${e.signal}: ${e.value} (${e.source ?? "no source"})`);
  return `${r.verdict} ${s.symbol} (${s.mint})\n${lines.join("\n")}\n${extra}\nData: CoinGecko API`;
}

function exitSummary(route: RouteResult, realisedPct: number): string {
  if (route.kind === "noroute") return `No route found. A $${POSITION_USD} position could not be sold.`;
  if (route.kind === "untradable") return "Token is not indexed by Jupiter, so the exit could not be verified.";
  if (route.kind === "error") return "Route check unavailable.";
  return `Route found. A $${POSITION_USD} position would fetch $${(route.outUsd ?? 0).toFixed(2)} (${realisedPct.toFixed(1)}% of its value).`;
}

function flaggedLines(r: Result): { label: string; value: string; source?: string }[] {
  return r.evidence
    .filter((e) => e.severity > 0)
    .map((e) => ({ label: LABELS[e.signal] ?? e.signal, value: e.value, source: e.source }));
}

// Compact, readable output for the terminal (and the demo video).
function terminalText(s: Snapshot, label: string, r: Result, exit: string): string {
  const flags = flaggedLines(r).map((f) => `    - ${f.label}: ${f.value}`);
  return [
    "",
    `${label}  ${s.symbol}  ${short(s.mint)}   (verdict: ${r.verdict})`,
    "  Why it was flagged",
    ...flags,
    "  Exit check (Jupiter, mainnet)",
    `    ${exit}`,
    "  Data: CoinGecko API",
  ].join("\n");
}

function telegramHtml(s: Snapshot, label: string, r: Result, exit: string, receiptLine: string): string {
  const flags = flaggedLines(r).map((f) => {
    const src = f.source ? ` (<a href="${esc(f.source)}">source</a>)` : "";
    return `• <b>${esc(f.label)}:</b> ${esc(f.value)}${src}`;
  });
  return [
    `${DOT[label] ?? ""} <b>${label}</b> · ${esc(s.symbol)}`,
    `<code>${esc(s.mint)}</code>`,
    "",
    "<b>Exit check</b> (Jupiter, mainnet)",
    esc(exit),
    "",
    "<b>Why it was flagged</b>",
    ...flags,
    "",
    receiptLine,
    "<i>Data: CoinGecko API</i>",
  ].join("\n");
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

  const exit = exitSummary(route, realisedPct);
  console.log(terminalText(s, label, r, exit));

  if (label === "UNVERIFIED") return;
  if (label === "EXITABLE") {
    await notify(telegramHtml(s, label, r, exit, "<b>Action:</b> none, position can still be sold"));
    console.log(`  [skip] ${s.symbol}: ${label}, no exit`);
    return;
  }

  // RUGGED: sign a receipt (unless dry run), then send one complete message.
  if (DRY_RUN) {
    console.log(`  [exit] DRY RUN ${s.symbol}: ${label}, no receipt sent`);
    await notify(telegramHtml(s, label, r, exit, "<b>Receipt:</b> not sent (dry run)"));
    return;
  }
  const record = canonicalNote(s, r, `Exit check: ${route.note}; $${POSITION_USD} position => ${label}`);
  try {
    const sig = await sendReceipt(record, label);
    const url = `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
    console.log(`  [receipt] ${url}`);
    await notify(telegramHtml(s, label, r, exit, `<b>Receipt:</b> <a href="${esc(url)}">signed memo on Solana devnet</a>`));
  } catch (e) {
    console.error(`  [receipt failed] ${(e as Error).message}`);
    await notify(telegramHtml(s, label, r, exit, "<b>Receipt:</b> failed to send"));
  }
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
        console.log(`${r.verdict.padEnd(6)} ${s.symbol}  safe size $${r.maxSafeUsd}`);
      }
    } catch (e) {
      console.error(`[${mint}]`, (e as Error).message);
    }
  }
}

if (!WATCHLIST.length) throw new Error("Set WATCHLIST in .env");
await tick();
setInterval(tick, INTERVAL_MS);
