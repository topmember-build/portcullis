// SYNTHETIC unit-test fixtures. Not a demo and not a real event.
// The demo replay must be a real recorded event saved to fixtures/ and labelled "replay".
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../src/engine.ts";
import { DEFAULT_POLICY } from "../src/types.ts";
import type { Snapshot } from "../src/types.ts";

const base: Snapshot = {
  mint: "TESTMINT", symbol: "TEST", at: Date.now(),
  poolPriceUsd: 1, marketPriceUsd: 1, liquidityUsd: 200_000, volume24hUsd: 100_000,
  poolCreatedAt: Date.now() - 10 * 86_400_000, top10HolderPct: 20,
  mintAuthorityActive: false, freezeAuthorityActive: false, isHoneypot: false, sources: {},
};

test("healthy token allows a small order", () => {
  assert.equal(evaluate(base, null, DEFAULT_POLICY, 100).verdict, "ALLOW");
});

test("oversized order reduces and returns a max safe size", () => {
  const r = evaluate(base, null, DEFAULT_POLICY, 10_000);
  assert.equal(r.verdict, "REDUCE");
  assert.equal(r.maxSafeUsd, 2000);
});

test("liquidity pulled between ticks forces BLOCK (exit)", () => {
  const rugged = { ...base, liquidityUsd: 60_000 };
  const r = evaluate(rugged, base, DEFAULT_POLICY, 100);
  assert.equal(r.verdict, "BLOCK");
  assert.ok(r.evidence.some((e) => e.signal === "liquidity_drop" && e.severity === 2));
});

test("holder concentration + price gap blocks", () => {
  const r = evaluate({ ...base, top10HolderPct: 72, poolPriceUsd: 0.7 }, null, DEFAULT_POLICY, 100);
  assert.equal(r.verdict, "BLOCK");
});
