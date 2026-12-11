export type Snapshot = {
  mint: string;
  symbol: string;
  at: number;                 // ms epoch
  poolPriceUsd: number;       // onchain (pool) price
  marketPriceUsd: number | null; // CoinGecko aggregated price, if listed
  liquidityUsd: number;       // pool reserve in USD
  volume24hUsd: number;
  poolCreatedAt: number | null;
  top10HolderPct: number | null;
  mintAuthorityActive: boolean | null;
  freezeAuthorityActive: boolean | null;
  isHoneypot: boolean | null;
  decimals: number | null;
  sources: Record<string, string>; // signal -> CoinGecko URL that produced the number
};

export type Severity = 0 | 1 | 2; // 0 ok, 1 caution, 2 danger

export type Evidence = {
  signal: string;
  severity: Severity;
  value: string;
  rule: string;
  source?: string;
};

export type Verdict = "ALLOW" | "REDUCE" | "BLOCK";

export type Result = {
  verdict: Verdict;
  maxSafeUsd: number;
  evidence: Evidence[];
};

export type Policy = {
  maxImpactPct: number;        // max acceptable price impact of our order
  liquidityDropExitPct: number;// liquidity fall between ticks that forces exit
  top10Warn: number;
  top10Block: number;
  divergenceWarnPct: number;
  divergenceBlockPct: number;
  volLiqWarn: number;
  volLiqBlock: number;
  minPoolAgeHours: number;
};

export const DEFAULT_POLICY: Policy = {
  maxImpactPct: 2,
  liquidityDropExitPct: 30,
  top10Warn: 35,
  top10Block: 60,
  divergenceWarnPct: 5,
  divergenceBlockPct: 15,
  volLiqWarn: 10,
  volLiqBlock: 30,
  minPoolAgeHours: 24,
};
