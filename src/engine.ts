import type { Evidence, Policy, Result, Severity, Snapshot, Verdict } from "./types.ts";

const sev = (cond2: boolean, cond1: boolean): Severity => (cond2 ? 2 : cond1 ? 1 : 0);

export function evaluate(
  s: Snapshot,
  prev: Snapshot | null,
  policy: Policy,
  orderUsd: number,
): Result {
  const ev: Evidence[] = [];
  const src = (k: string) => s.sources[k];

  // 1. Liquidity depth: constant-product approximation, impact ~ order / (reserve/2).
  const halfReserve = Math.max(s.liquidityUsd / 2, 1);
  const impactPct = (orderUsd / halfReserve) * 100;
  const maxSafeUsd = Math.max(0, Math.floor((halfReserve * policy.maxImpactPct) / 100));
  ev.push({
    signal: "liquidity_depth",
    // Oversized order is a sizing problem (REDUCE), not danger. Only a dead pool is danger.
    severity: sev(maxSafeUsd < 1, impactPct > policy.maxImpactPct),
    value: `$${orderUsd} is ${impactPct > 999 ? ">999" : "~" + impactPct.toFixed(2)}% impact on $${Math.round(s.liquidityUsd)} liquidity`,
    rule: `impact <= ${policy.maxImpactPct}%`,
    source: src("liquidity"),
  });

  // 2. Liquidity change since last tick: the rug-in-progress signal.
  if (prev && prev.liquidityUsd > 0) {
    const dropPct = ((prev.liquidityUsd - s.liquidityUsd) / prev.liquidityUsd) * 100;
    ev.push({
      signal: "liquidity_drop",
      severity: sev(dropPct >= policy.liquidityDropExitPct, dropPct >= policy.liquidityDropExitPct / 2),
      value: `liquidity ${dropPct >= 0 ? "-" : "+"}${Math.abs(dropPct).toFixed(1)}% since last check`,
      rule: `drop < ${policy.liquidityDropExitPct}%`,
      source: src("liquidity"),
    });
  }

  // 3. Holder concentration.
  if (s.top10HolderPct !== null) {
    ev.push({
      signal: "holder_concentration",
      severity: sev(s.top10HolderPct >= policy.top10Block, s.top10HolderPct >= policy.top10Warn),
      value: `top 10 holders own ${s.top10HolderPct.toFixed(1)}%`,
      rule: `< ${policy.top10Warn}% ok, >= ${policy.top10Block}% danger`,
      source: src("holders"),
    });
  }

  // 4. Pool price vs CoinGecko market price.
  if (s.marketPriceUsd && s.marketPriceUsd > 0) {
    const div = (Math.abs(s.poolPriceUsd - s.marketPriceUsd) / s.marketPriceUsd) * 100;
    ev.push({
      signal: "price_divergence",
      severity: sev(div >= policy.divergenceBlockPct, div >= policy.divergenceWarnPct),
      value: `pool ${s.poolPriceUsd} vs market ${s.marketPriceUsd} (${div.toFixed(1)}% gap)`,
      rule: `gap < ${policy.divergenceWarnPct}%`,
      source: src("market_price"),
    });
  }

  // 5. Volume / liquidity ratio (wash trading or pump pressure).
  const vl = s.liquidityUsd > 0 ? s.volume24hUsd / s.liquidityUsd : Infinity;
  ev.push({
    signal: "volume_to_liquidity",
    severity: sev(vl >= policy.volLiqBlock, vl >= policy.volLiqWarn),
    value: `24h volume is ${Number.isFinite(vl) ? Math.min(vl, 999).toFixed(1) : "inf"}x liquidity`,
    rule: `< ${policy.volLiqWarn}x`,
    source: src("volume"),
  });

  // 6. Pool age.
  if (s.poolCreatedAt) {
    const ageH = (s.at - s.poolCreatedAt) / 3_600_000;
    ev.push({
      signal: "pool_age",
      severity: sev(false, ageH < policy.minPoolAgeHours),
      value: `pool is ${ageH.toFixed(1)}h old`,
      rule: `>= ${policy.minPoolAgeHours}h`,
      source: src("pool"),
    });
  }

  // 7. Token authorities.
  if (s.mintAuthorityActive !== null || s.freezeAuthorityActive !== null) {
    const live = [s.mintAuthorityActive && "mint", s.freezeAuthorityActive && "freeze"].filter(Boolean);
    ev.push({
      signal: "authorities",
      severity: live.length ? 1 : 0,
      value: live.length ? `${live.join(" + ")} authority still active` : "authorities renounced",
      rule: "authorities renounced",
      source: src("info"),
    });
  }

  if (s.isHoneypot !== null) {
    ev.push({
      signal: "honeypot",
      severity: s.isHoneypot ? 2 : 0,
      value: s.isHoneypot ? "flagged as honeypot" : "not flagged as honeypot",
      rule: "not a honeypot",
      source: src("info"),
    });
  }

  const danger = ev.some((e) => e.severity === 2);
  const cautions = ev.filter((e) => e.severity === 1).length;
  const verdict: Verdict = danger ? "BLOCK" : cautions >= 2 || impactPct > policy.maxImpactPct ? "REDUCE" : "ALLOW";

  return { verdict, maxSafeUsd, evidence: ev };
}
