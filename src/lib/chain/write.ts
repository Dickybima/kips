import { encodeAbiParameters, encodePacked, maxUint256, parseEventLogs, type Address, type Hex, type WalletClient } from "viem";
import { clankerFactoryAbi, clankerTokenAbi, permit2Abi, routerAbi } from "./abi";
import { CLANKER, KIPS_INTERFACE, UNISWAP, appChain, publicClient } from "./chain";
import type { PoolInfo, PoolKey } from "./read";
import { encodeDescription, type LaunchForm } from "../kips/agent";

// ---------------------------------------------------------------------------
// Launch (Clanker v5, prepared with the official SDK)

export interface LaunchRequest {
  form: LaunchForm;
  account: Address;
  /** Receives the creator share of the taxes. For KIPS this is the agent's own wallet. */
  creatorFeeRecipient: Address;
  /** Buy and sell tax, in basis points of each trade (Clanker allows 1% to 10%). */
  taxBps: number;
  /** Share of each tax that is burned, in basis points of the tax. */
  burnShareBps: number;
  /** ETH spent on the creator's first buy, in wei. 0 launches without buying. */
  initialBuy: bigint;
  slippageBps: bigint;
}

export interface PreparedLaunch {
  token: Address;
  /** Tokens the initial buy is simulated to receive (0 when not buying). */
  tokensOut: bigint;
  value: bigint;
  send: (wallet: WalletClient) => Promise<Hex>;
}

const PLATFORM_OF = { twitter: "x", telegram: "telegram", discord: "discord", website: "website" } as const;

/** The Clanker token config for a KIPS launch. */
export function clankerTokenConfig(req: LaunchRequest) {
  const { form } = req;
  const socialMediaUrls = (Object.keys(PLATFORM_OF) as (keyof typeof PLATFORM_OF)[])
    .map((k) => ({ platform: PLATFORM_OF[k], url: form.socials[k].trim() }))
    .filter((s) => s.url);
  const taxPct = req.taxBps / 100;
  const ethAmount = req.initialBuy > 0n ? formatUnitsExact(req.initialBuy) : null;
  return {
    name: form.name.trim(),
    symbol: form.symbol.trim(),
    image: form.logo.trim(),
    metadata: { description: encodeDescription(form.about, form.profile), ...(socialMediaUrls.length ? { socialMediaUrls } : {}) },
    context: { interface: KIPS_INTERFACE },
    tokenAdmin: req.account,
    buyFee: taxPct,
    sellFee: taxPct,
    ...(req.burnShareBps > 0 ? { burn: req.burnShareBps / 100 } : {}),
    rewards: { recipients: [{ admin: req.account, recipient: req.creatorFeeRecipient, bps: 10_000 }] },
    ...(ethAmount ? { devBuy: { ethAmount } } : {}),
  };
}

/** Wei as an exact decimal ETH string ("0.01"), as the SDK expects for small amounts. */
function formatUnitsExact(wei: bigint): string {
  const s = wei.toString().padStart(19, "0");
  const int = s.slice(0, -18).replace(/^0+(?=\d)/, "");
  const frac = s.slice(-18).replace(/0+$/, "");
  return frac ? `${int}.${frac}` : int;
}

/**
 * Builds the launch with clanker-sdk and simulates it against current chain
 * state. Nothing is signed here: the caller shows the result, then calls `send`.
 */
export async function prepareLaunch(req: LaunchRequest): Promise<PreparedLaunch> {
  // The SDK is large; it loads only when someone launches.
  const { Clanker } = await import("clanker-sdk/v5");
  const clanker = new Clanker({ publicClient: publicClient as never });
  const slippage = Number(req.slippageBps) / 100;
  const tx = await clanker.getDeployTransaction(clankerTokenConfig(req) as never, {
    account: req.account,
    // The deadline starts before the wallet prompt; leave time to read and sign.
    deadlineSeconds: 900,
    ...(slippage > 0 && slippage < 50 ? { devBuySlippagePercent: slippage } : {}),
  });
  const { result } = await publicClient.simulateContract({
    account: req.account,
    address: tx.address,
    abi: tx.abi,
    functionName: tx.functionName as never,
    args: tx.args as never,
    value: tx.value,
  });
  const out = result as unknown as readonly [Address, Hex, bigint?];
  return {
    token: out[0],
    tokensOut: out[2] ?? 0n,
    value: tx.value ?? 0n,
    send: (wallet) =>
      wallet.writeContract({
        account: req.account,
        chain: appChain,
        address: tx.address,
        abi: tx.abi,
        functionName: tx.functionName as never,
        args: tx.args as never,
        value: tx.value,
      } as never),
  };
}

/** Waits for the launch and returns the token address from the factory's Launched event. */
export async function waitForLaunch(hash: Hex): Promise<Address> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("Launch transaction reverted.");
  const [log] = parseEventLogs({ abi: clankerFactoryAbi, eventName: "Launched", logs: receipt.logs }).filter(
    (l) => l.address.toLowerCase() === CLANKER.factory.toLowerCase(),
  );
  if (!log) throw new Error("Launch confirmed but no Launched event was found.");
  return log.args.token;
}

// ---------------------------------------------------------------------------
// Trades (Uniswap v4 Universal Router)

/** Universal Router command and v4 router actions. */
const V4_SWAP = "0x10";
const SWAP_EXACT_IN_SINGLE = 0x06;
const SETTLE_ALL = 0x0c;
const TAKE_ALL = 0x0f;

const poolKeyType = {
  type: "tuple",
  components: [
    { name: "currency0", type: "address" },
    { name: "currency1", type: "address" },
    { name: "fee", type: "uint24" },
    { name: "tickSpacing", type: "int24" },
    { name: "hooks", type: "address" },
  ],
} as const;

/** Encodes one exact-input swap through a single v4 pool for the Universal Router. */
export function encodeV4Swap(key: PoolKey, zeroForOne: boolean, amountIn: bigint, minOut: bigint): { commands: Hex; inputs: Hex[] } {
  const [inCurrency, outCurrency] = zeroForOne ? [key.currency0, key.currency1] : [key.currency1, key.currency0];
  const swap = encodeAbiParameters(
    [
      {
        type: "tuple",
        components: [
          { name: "poolKey", ...poolKeyType },
          { name: "zeroForOne", type: "bool" },
          { name: "amountIn", type: "uint128" },
          { name: "amountOutMinimum", type: "uint128" },
          { name: "hookData", type: "bytes" },
        ],
      },
    ],
    [{ poolKey: key, zeroForOne, amountIn, amountOutMinimum: minOut, hookData: "0x" }],
  );
  const settle = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [inCurrency, amountIn]);
  const take = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [outCurrency, minOut]);
  const actions = encodePacked(["uint8", "uint8", "uint8"], [SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL]);
  return { commands: V4_SWAP, inputs: [encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [actions, [swap, settle, take]])] };
}

const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 20 * 60);

async function confirm(hash: Hex): Promise<Hex> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("Transaction reverted.");
  return hash;
}

/** Buys the token with `ethIn` wei, receiving at least `minTokensOut`. */
export async function buy(wallet: WalletClient, account: Address, pool: PoolInfo, ethIn: bigint, minTokensOut: bigint): Promise<Hex> {
  const { commands, inputs } = encodeV4Swap(pool.key, !pool.tokenIsCurrency0, ethIn, minTokensOut);
  const { request } = await publicClient.simulateContract({
    account,
    address: UNISWAP.router,
    abi: routerAbi,
    functionName: "execute",
    args: [commands, inputs, deadline()],
    value: ethIn,
  });
  return confirm(await wallet.writeContract({ ...request, chain: appChain }));
}

const MAX_UINT160 = (1n << 160n) - 1n;
const PERMIT_LIFETIME = 30 * 24 * 60 * 60;

/**
 * The router takes tokens through Permit2: the token must allow Permit2, and
 * Permit2 must allow the router. Asks for each approval only when it is missing.
 * Returns how many approvals were sent.
 */
export async function ensureSellApprovals(wallet: WalletClient, account: Address, token: Address, amount: bigint): Promise<number> {
  let sent = 0;
  const allowance = await publicClient.readContract({ address: token, abi: clankerTokenAbi, functionName: "allowance", args: [account, UNISWAP.permit2] });
  if (allowance < amount) {
    const { request } = await publicClient.simulateContract({ account, address: token, abi: clankerTokenAbi, functionName: "approve", args: [UNISWAP.permit2, maxUint256] });
    await confirm(await wallet.writeContract({ ...request, chain: appChain }));
    sent++;
  }
  const [permitted, expiration] = await publicClient.readContract({ address: UNISWAP.permit2, abi: permit2Abi, functionName: "allowance", args: [account, token, UNISWAP.router] });
  if (permitted < amount || expiration < Math.floor(Date.now() / 1000) + 600) {
    const { request } = await publicClient.simulateContract({
      account,
      address: UNISWAP.permit2,
      abi: permit2Abi,
      functionName: "approve",
      args: [token, UNISWAP.router, MAX_UINT160, Math.floor(Date.now() / 1000) + PERMIT_LIFETIME],
    });
    await confirm(await wallet.writeContract({ ...request, chain: appChain }));
    sent++;
  }
  return sent;
}

/** Sells `tokensIn` for at least `minEthOut` wei. Approvals are requested first if missing. */
export async function sell(wallet: WalletClient, account: Address, pool: PoolInfo, tokensIn: bigint, minEthOut: bigint): Promise<Hex> {
  await ensureSellApprovals(wallet, account, pool.token, tokensIn);
  const { commands, inputs } = encodeV4Swap(pool.key, pool.tokenIsCurrency0, tokensIn, minEthOut);
  const { request } = await publicClient.simulateContract({
    account,
    address: UNISWAP.router,
    abi: routerAbi,
    functionName: "execute",
    args: [commands, inputs, deadline()],
  });
  return confirm(await wallet.writeContract({ ...request, chain: appChain }));
}
