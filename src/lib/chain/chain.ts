import { createPublicClient, defineChain, http, zeroAddress, type Address } from "viem";

const env = import.meta.env ?? {};

/** X Layer mainnet (OKX's L2). Its public RPC allows browser calls (CORS). */
export const RPC_URL: string = env.VITE_RPC_URL || "https://rpc.xlayer.tech";
export const EXPLORER_URL: string = (env.VITE_EXPLORER_URL || "https://web3.okx.com/explorer/x-layer").replace(/\/$/, "");

export const appChain = defineChain({
  id: 196,
  name: "X Layer",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
  blockExplorers: { default: { name: "OKX Explorer", url: EXPLORER_URL } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});

/**
 * Xeno, the launchpad on X Layer (xeno.cash/docs/contracts). A token starts on
 * a price curve inside a Uniswap v4 pool whose hook takes the trading tax, then
 * migrates in the same pool once the curve has raised its target.
 */
export const XENO = {
  factory: "0xd8661274b6b7e4c576a18cbd797f7727d73608e4",
  hook: "0xe6962a9523ae386c231b195892f0c6cd478ae8ec",
} as const satisfies Record<string, Address>;

/** Uniswap v4 on X Layer. Trades go through the Universal Router. */
export const UNISWAP = {
  poolManager: "0x360e68faccca8ca495c1b759fd9eee466db9fb32",
  router: "0x1cd182C94fcF42277B80DBB9060F88024809E61E",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  stateView: "0x76fd297e2d437cd7f76d50f01afe6160f86e9990",
} as const satisfies Record<string, Address>;

/** Native OKB is the zero address in Uniswap v4 and Xeno. KIPS launches are paired with OKB. */
export const NATIVE: Address = zeroAddress;

/** Xeno pools have no LP fee (the hook takes the tax) and a tick spacing of 10. */
export const POOL_FEE = 0;
export const TICK_SPACING = 10;

export const publicClient = createPublicClient({
  chain: appChain,
  // Reads made together are folded into Multicall3 calls, the rest go out in small batches.
  batch: { multicall: { batchSize: 4_096, wait: 16 } },
  transport: http(RPC_URL, { batch: { batchSize: 20, wait: 16 }, retryCount: 2 }),
});

export function explorerLink(kind: "tx" | "address" | "token", value: string): string {
  return `${EXPLORER_URL}/${kind === "token" ? "token" : kind}/${value}`;
}
