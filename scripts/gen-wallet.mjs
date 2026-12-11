import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { readFileSync, appendFileSync } from "node:fs";
if (/^AGENT_SECRET_KEY=./m.test(readFileSync(".env", "utf8"))) { console.error("key exists, not overwriting"); process.exit(1); }
const k = Keypair.generate();
appendFileSync(".env", `\nAGENT_SECRET_KEY=${bs58.encode(Uint8Array.from(k.secretKey))}\n`);
console.log("agent wallet address:", k.publicKey.toBase58());