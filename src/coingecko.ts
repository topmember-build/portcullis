import type { Snapshot } from "./types.ts";

const BASE = process.env.COINGECKO_BASE_URL ?? "https://pro-api.coingecko.com/api/v3";
const KEY = process.env.COINGECKO_API_KEY ?? "";

async function cg(path: string): Promise<{ url: string; json: any }> {
  const url = `${BASE}${path}`;
  const res = await fetch(url, { headers: KEY ? { "x-cg-pro-api-key": KEY } : {} });
  if (!res.ok) throw new Error(`CoinGecko ${res.status} for ${path}`);
  return { url, json: await res.json() };
}

const yn = (v: unknown): boolean | null => (v === "yes" ? true : v === "no" ? false : null);
const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

// NOTE: field names below follow CoinGecko's onchain (GeckoTerminal-style) responses.
// VERIFY each against the Docs MCP before relying on it, and save real responses to fixtures/.
export async function getSnapshot(mint: string): Promise<Snapshot> {
  const sources: Record<string, string> = {};

  // Top pool for the token: liquidity, volume, pool age, pool price.
  const pools = await cg(`/onchain/networks/solana/tokens/${mint}/pools?page=1`);
  const pool = pools.json?.data?.[0]?.attributes;
  if (!pool) throw new Error(`no pool found for ${mint}`);
  sources.liquidity = sources.volume = sources.pool = pools.url;

  // Token info: symbol, holder distribution, authorities.
  let info: any = null;
  try {
    const r = await cg(`/onchain/networks/solana/tokens/${mint}/info`);
    info = r.json?.data?.attributes;
    sources.info = sources.holders = r.url;
  } catch { /* info is optional; the engine skips signals with no data */ }

  // Aggregated market price, only present if the token is listed on CoinGecko.
  let market: number | null = null;
  try {
    const r = await cg(`/simple/token_price/solana?contract_addresses=${mint}&vs_currencies=usd`);
    market = num(r.json?.[mint]?.usd);
    sources.market_price = r.url;
  } catch { /* unlisted tokens have no market price */ }

  return {
    mint,
    symbol: info?.symbol ?? "?",
    at: Date.now(),
    poolPriceUsd: Number(pool.base_token_price_usd),
    marketPriceUsd: market,
    liquidityUsd: Number(pool.reserve_in_usd),
    volume24hUsd: Number(pool.volume_usd?.h24 ?? 0),
    poolCreatedAt: pool.pool_created_at ? Date.parse(pool.pool_created_at) : null,
    top10HolderPct: num(info?.holders?.distribution_percentage?.top_10),
    mintAuthorityActive: yn(info?.mint_authority),
    freezeAuthorityActive: yn(info?.freeze_authority),
    isHoneypot: yn(info?.is_honeypot),
    decimals: num(info?.decimals),
    sources,
  };
}
