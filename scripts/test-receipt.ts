import { quoteExit, sendReceipt } from "../src/exit.ts";

const route = await quoteExit("2JCmyAwmMP8iMpyC8tgMuHY2BhCaFLAAZX8foCBxpump", "1000000");
console.log("route:", route);
const sig = await sendReceipt("test incident note", "test");
console.log("https://explorer.solana.com/tx/" + sig + "?cluster=devnet");