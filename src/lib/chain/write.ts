import { BaseError, ContractFunctionRevertedError, encodeAbiParameters, encodePacked, maxUint256, parseEventLogs, toHex, type Address, type Hex, type WalletClient } from "viem";
import { permit2Abi, routerAbi, tokenAbi, xenoFactoryAbi } from "./abi";
import { NATIVE, UNISWAP, XENO, appChain, publicClient } from "./chain";
import { curveBuy } from "./quote";
import { INITIAL_SUPPLY, TAX_OPTIONS_BPS, type PoolInfo, type PoolKey } from "./read";
import type { LaunchForm } from "../kips/agent";
import { buildMetadata } from "../kips/meta";

const SITE = ((import.meta.env ?? {}).VITE_SITE_URL || "").replace(/\/$/, "");

// ---------------------------------------------------------------------------
// Launch (Xeno on X Layer)

export interface LaunchRequest {
  form: LaunchForm;
  account: Address;
  /** Receives the creator fee. For KIPS this is the agent's own wallet. */
  creatorFeeRecipient: Address;
  /** Total tax on each trade, in basis points: one of Xeno's options (0.3% to 3%). */
  taxBps: number;
  /** Anti-sniper period in seconds: 0, 30, 60 or 120. */
  guardSeconds: number;
  /** OKB spent on the creator's opening buy, in wei. 0 launches without buying. */
  initialBuy: bigint;
  slippageBps: bigint;
}

export interface PreparedLaunch {
  token: Address;
  /** Tokens the opening buy is expected to receive (0 when not buying). */
  tokensOut: bigint;
  value: bigint;
  metadataURI: string;
  send: (wallet: WalletClient) => Promise<Hex>;
}

/**
 * Every OKB launch starts at the same point of the same curve, sized by the
 * raise target: tick 177,420 with 150,717,077,003,305,594,047,434 units of
 * liquidity for a 59.9988 OKB target (read from launches on X Layer).
 */
const START_SQRT_PRICE = 564044429159613906417606667053673n;
const REF_LIQUIDITY = 150717077003305594047434n;
const REF_TARGET = 59998828827286194176n;

export const launchCurveLiquidity = (target: bigint) => (REF_LIQUIDITY * target) / REF_TARGET;

/** Tokens an opening buy of `okbIn` receives at launch, after the tax. */
export function openingBuyTokens(okbIn: bigint, taxBps: number, target: bigint): bigint {
  const net = okbIn - (okbIn * BigInt(Math.round(taxBps * 100))) / 1_000_000n;
  return curveBuy(START_SQRT_PRICE, launchCurveLiquidity(target), net);
}

export class LaunchError extends Error {}

/** Stores the token's metadata file on the KIPS server and returns its URL. */
export async function uploadMetadata(form: LaunchForm): Promise<string> {
  const site = SITE || location.origin;
  const res = await fetch(`${SITE}/api/meta`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(buildMetadata(form, site)),
  }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as { metadataURI?: string; error?: string } | null;
  if (!res?.ok || !body?.metadataURI) throw new LaunchError(body?.error ?? "The token details could not be saved. Try again.");
  return body.metadataURI;
}

const randomSalt = (): Hex => toHex(crypto.getRandomValues(new Uint8Array(32)));

/** A salt the factory accepts for this creator, name and ticker, and the token address it gives. */
async function pickSalt(account: Address, name: string, symbol: string): Promise<{ salt: Hex; token: Address }> {
  for (let i = 0; i < 24; i++) {
    const salt = randomSalt();
    try {
      const token = await publicClient.readContract({
        address: XENO.factory,
        abi: xenoFactoryAbi,
        functionName: "predictToken",
        args: [account, salt, name, symbol, NATIVE, 0],
      });
      return { salt, token };
    } catch (e) {
      const reverted = e instanceof BaseError ? e.walk((x) => x instanceof ContractFunctionRevertedError) : null;
      if (!(reverted instanceof ContractFunctionRevertedError)) throw e;
      // NoValidAddress: this salt gives an address the pool cannot use; try another.
    }
  }
  throw new LaunchError("Launches are not open right now.");
}

/** Reads the launch terms, picks a salt and simulates the launch. Nothing is signed here. */
export async function prepareLaunch(req: LaunchRequest, metadataURI: string): Promise<PreparedLaunch> {
  if (!(TAX_OPTIONS_BPS as readonly number[]).includes(req.taxBps)) throw new LaunchError("Pick a tax of 0.3%, 1%, 1.5%, 2%, 2.5% or 3%.");
  const name = req.form.name.trim();
  const symbol = req.form.symbol.trim();
  const feePpm = req.taxBps * 100;
  const noTax = req.taxBps === TAX_OPTIONS_BPS[0];
  const [quote, padFeePpm, paused, treasury] = await Promise.all([
    publicClient.readContract({ address: XENO.factory, abi: xenoFactoryAbi, functionName: "quotes", args: [NATIVE] }),
    publicClient.readContract({ address: XENO.factory, abi: xenoFactoryAbi, functionName: "padFeeOf", args: [feePpm] }),
    publicClient.readContract({ address: XENO.factory, abi: xenoFactoryAbi, functionName: "launchesPaused" }),
    noTax ? publicClient.readContract({ address: XENO.factory, abi: xenoFactoryAbi, functionName: "treasury" }) : null,
  ]);
  if (paused) throw new LaunchError("Xeno has paused launches for now. Try again later.");
  if (!quote[0]) throw new LaunchError("Launches paired with OKB are closed right now.");
  const target = quote[3];
  let tokensOut = 0n;
  let minOpeningTokens = 0n;
  if (req.initialBuy > 0n) {
    tokensOut = openingBuyTokens(req.initialBuy, req.taxBps, target);
    if (tokensOut > (INITIAL_SUPPLY * 500n) / 10_000n) throw new LaunchError("The opening buy can take at most 5% of the supply. Lower the amount.");
    minOpeningTokens = (tokensOut * (10_000n - req.slippageBps)) / 10_000n;
    if (minOpeningTokens <= 0n) throw new LaunchError("The opening buy is too small to trade.");
  }
  const { salt, token } = await pickSalt(req.account, name, symbol);
  if (req.creatorFeeRecipient.toLowerCase() === token.toLowerCase()) throw new LaunchError("The fee wallet cannot be the token itself.");
  const params = {
    name,
    symbol,
    metadataURI,
    quote: NATIVE,
    feePpm,
    padFeePpm,
    target,
    // With "No tax" (0.3%) there is no creator fee, and Xeno requires its treasury as payout.
    payout: treasury ?? req.creatorFeeRecipient,
    openingBuy: req.initialBuy,
    minOpeningTokens,
    salt,
    guardSeconds: req.guardSeconds,
    holderBps: 0,
    unlistedPair: false,
    payoutData: "0x" as Hex,
  };
  const { result } = await publicClient.simulateContract({
    account: req.account,
    address: XENO.factory,
    abi: xenoFactoryAbi,
    functionName: "launch",
    args: [params],
    value: req.initialBuy,
  });
  return {
    token: result,
    tokensOut,
    value: req.initialBuy,
    metadataURI,
    send: (wallet) =>
      wallet.writeContract({
        account: req.account,
        chain: appChain,
        address: XENO.factory,
        abi: xenoFactoryAbi,
        functionName: "launch",
        args: [params],
        value: req.initialBuy,
      }),
  };
}

/** Waits for the launch and returns the token address from the factory's Launched event. */
export async function waitForLaunch(hash: Hex): Promise<Address> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("Launch transaction reverted.");
  const [log] = parseEventLogs({ abi: xenoFactoryAbi, eventName: "Launched", logs: receipt.logs }).filter(
    (l) => l.address.toLowerCase() === XENO.factory.toLowerCase(),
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

/** Buys the token with `okbIn` wei, receiving at least `minTokensOut`. */
export async function buy(wallet: WalletClient, account: Address, pool: PoolInfo, okbIn: bigint, minTokensOut: bigint): Promise<Hex> {
  const { commands, inputs } = encodeV4Swap(pool.key, !pool.tokenIsCurrency0, okbIn, minTokensOut);
  const { request } = await publicClient.simulateContract({
    account,
    address: UNISWAP.router,
    abi: routerAbi,
    functionName: "execute",
    args: [commands, inputs, deadline()],
    value: okbIn,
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
  const allowance = await publicClient.readContract({ address: token, abi: tokenAbi, functionName: "allowance", args: [account, UNISWAP.permit2] });
  if (allowance < amount) {
    const { request } = await publicClient.simulateContract({ account, address: token, abi: tokenAbi, functionName: "approve", args: [UNISWAP.permit2, maxUint256] });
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

/** Sells `tokensIn` for at least `minOkbOut` wei. Approvals are requested first if missing. */
export async function sell(wallet: WalletClient, account: Address, pool: PoolInfo, tokensIn: bigint, minOkbOut: bigint): Promise<Hex> {
  await ensureSellApprovals(wallet, account, pool.token, tokensIn);
  const { commands, inputs } = encodeV4Swap(pool.key, pool.tokenIsCurrency0, tokensIn, minOkbOut);
  const { request } = await publicClient.simulateContract({
    account,
    address: UNISWAP.router,
    abi: routerAbi,
    functionName: "execute",
    args: [commands, inputs, deadline()],
  });
  return confirm(await wallet.writeContract({ ...request, chain: appChain }));
}
