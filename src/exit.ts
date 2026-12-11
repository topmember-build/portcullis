import { Connection, Keypair, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createMemoInstruction } from "@solana/spl-memo";
import { createHash } from "node:crypto";
import bs58 from "bs58";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUP = process.env.JUPITER_QUOTE_URL ?? "https://lite-api.jup.ag/swap/v1/quote";
const conn = new Connection(process.env.SOLANA_RPC ?? "https://api.devnet.solana.com", "confirmed");

export type RouteResult = {
  found: boolean;
  kind: "route" | "noroute" | "untradable" | "error";
  outUsd?: number;
  note: string;
};

// Read-only mainnet quote. No funds needed.
export async function quoteExit(mint: string, rawAmount: string): Promise<RouteResult> {
  try {
    const r = await fetch(`${JUP}?inputMint=${mint}&outputMint=${USDC}&amount=${rawAmount}&slippageBps=300`);
    if (!r.ok) {
      const body = (await r.text()).slice(0, 120);
      if (/TOKEN_NOT_TRADABLE|not tradable/i.test(body))
        return { found: false, kind: "untradable", note: "not tradable on Jupiter (not indexed yet, or restricted)" };
      if (/no routes?|NO_ROUTES_FOUND/i.test(body))
        return { found: false, kind: "noroute", note: `no route: ${body}` };
      return { found: false, kind: "error", note: `quote error ${r.status}: ${body}` };
    }
    const q: any = await r.json();
    return { found: true, kind: "route", outUsd: Number(q.outAmount) / 1e6, note: "route found on mainnet" };
  } catch (e) {
    return { found: false, kind: "error", note: `quote failed: ${(e as Error).message}` };
  }
}

// Signed devnet transaction carrying a hash of the incident note and its classification.
export async function sendReceipt(incidentNote: string, label: string): Promise<string> {
  const secret = process.env.AGENT_SECRET_KEY;
  if (!secret) throw new Error("AGENT_SECRET_KEY missing");
  const kp = Keypair.fromSecretKey(bs58.decode(secret));
  const hash = createHash("sha256").update(incidentNote).digest("hex").slice(0, 32);
  const memo = `portcullis:v1:${hash}:${label}`;
  const tx = new Transaction().add(createMemoInstruction(memo, [kp.publicKey]));
  return sendAndConfirmTransaction(conn, tx, [kp]);
}