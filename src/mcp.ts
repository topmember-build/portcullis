import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { getSnapshot } from "./coingecko.ts";
import { evaluate } from "./engine.ts";
import { DEFAULT_POLICY } from "./types.ts";

const server = new McpServer({ name: "portcullis", version: "0.1.0" });

server.tool(
  "portcullis_check",
  "Check a Solana token before trading it. Returns ALLOW/REDUCE/BLOCK, a max safe order size in USD, and sourced evidence.",
  { mint: z.string(), orderUsd: z.number().positive() },
  async ({ mint, orderUsd }) => {
    const r = evaluate(await getSnapshot(mint), null, DEFAULT_POLICY, orderUsd);
    return { content: [{ type: "text", text: JSON.stringify(r, null, 2) }] };
  },
);

await server.connect(new StdioServerTransport());
