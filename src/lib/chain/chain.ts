import { createPublicClient, defineChain, http, zeroAddress, type Address } from "viem";
import { base } from "viem/chains";

const env = import.meta.env ?? {};

/**
 * Base mainnet. The official public RPC (mainnet.base.org) refuses log reads,
 * which Explore needs, so the default is PublicNode; set VITE_RPC_URL to a
 * keyed provider (Alchemy, QuickNode, ...) for heavier traffic.
 */
export const RPC_URL: string = env.VITE_RPC_URL || "https://base-rpc.publicnode.com";
export const EXPLORER_URL: string = (env.VITE_EXPLORER_URL || "https://basescan.org").replace(/\/$/, "");

export const appChain = defineChain({
  ...base,
  rpcUrls: { default: { http: [RPC_URL] } },
  blockExplorers: { default: { name: "BaseScan", url: EXPLORER_URL } },
});

/**
 * Clanker v5 on Base (the "Tax" launchpad), from clanker-sdk@5.1.1's
 * TAX_ADDRESSES and checked on chain. Tokens launch straight into a Uniswap v4
 * pool whose hook takes the buy and sell taxes.
 */
export const CLANKER = {
  factory: "0x572e88D3cD7f23E4241EB6ceDD96667271bF09A0",
  hook: "0x5E320eA6278107968C119942E57d876c5F922AcC",
  escrow: "0x5dd237d1f716C65426CCd2FAe82B95109825FA61",
  tokenDeployer: "0xc25FfE6374EdcCb5bFCcA3b9684046a426AbCE6A",
} as const satisfies Record<string, Address>;

/** Uniswap v4 on Base: trades go through the Universal Router, quotes through V4Quoter. */
export const UNISWAP = {
  poolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b",
  quoter: "0x0d5e0F971ED27FBfF6c2837bf31316121532048D",
  router: "0x6fF5693b99212Da76ad316178A184AB56D299b43",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  stateView: "0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71",
} as const satisfies Record<string, Address>;

/** Native ETH is the zero address in Uniswap v4 and Clanker. */
export const NATIVE: Address = zeroAddress;

/** KIPS marks its launches with this Clanker context interface. */
export const KIPS_INTERFACE = "KIPS";

/**
 * KIPS moved to Base after this block, so no KIPS launch on Base is older.
 * Explore scans Clanker launches from here on.
 */
export const KIPS_START_BLOCK = 75_270_000n;

/** The RPC answers log queries over at most this many blocks. */
export const LOG_RANGE = 49_000n;

export const publicClient = createPublicClient({
  chain: appChain,
  // Reads made together are folded into Multicall3 calls (deployed on Base at
  // the canonical address), the rest go out in small JSON-RPC batches.
  batch: { multicall: { batchSize: 4_096, wait: 16 } },
  transport: http(RPC_URL, { batch: { batchSize: 20, wait: 16 }, retryCount: 2 }),
});

export function explorerLink(kind: "tx" | "address" | "token", value: string): string {
  return `${EXPLORER_URL}/${kind}/${value}`;
}
