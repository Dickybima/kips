// Quotes come from Uniswap's V4Quoter, which simulates the swap through the
// pool, so the Clanker hook's buy and sell taxes are already in the numbers.
import { BaseError, ContractFunctionRevertedError, decodeErrorResult, type Hex } from "viem";
import { quoterAbi, quoterErrorAbi } from "./abi";
import { UNISWAP, publicClient } from "./chain";
import type { PoolInfo } from "./read";

export const BPS = 10_000n;

export class QuoteError extends Error {}

/** Explains a reverted quote; the Quoter wraps pool errors in UnexpectedRevertBytes. */
function explain(e: unknown): Error {
  const raw = e instanceof BaseError ? e.walk((x) => x instanceof ContractFunctionRevertedError) : null;
  const data = raw instanceof ContractFunctionRevertedError ? (raw.raw as Hex | undefined) : undefined;
  if (data) {
    try {
      const outer = decodeErrorResult({ abi: quoterErrorAbi, data });
      if (outer.errorName === "UnexpectedRevertBytes") {
        const inner = decodeErrorResult({ abi: quoterErrorAbi, data: outer.args[0] });
        if (inner.errorName === "NotEnoughLiquidity") return new QuoteError("The pool does not hold enough ETH for this sell yet.");
      }
      if (outer.errorName === "NotEnoughLiquidity") return new QuoteError("The pool does not hold enough ETH for this sell yet.");
    } catch {
      // fall through to the generic message
    }
  }
  return new QuoteError("This trade cannot be quoted right now. Try a smaller amount.");
}

async function quote(pool: PoolInfo, zeroForOne: boolean, amountIn: bigint): Promise<bigint> {
  if (amountIn <= 0n) throw new QuoteError("The amount must be above zero.");
  if (amountIn >= 2n ** 128n) throw new QuoteError("The amount is too large.");
  try {
    const { result } = await publicClient.simulateContract({
      address: UNISWAP.quoter,
      abi: quoterAbi,
      functionName: "quoteExactInputSingle",
      args: [{ poolKey: pool.key, zeroForOne, exactAmount: amountIn, hookData: "0x" }],
    });
    return result[0];
  } catch (e) {
    throw explain(e);
  }
}

/** Selling ETH for the token means swapping currency0 for currency1 when ETH is currency0. */
const buyDirection = (pool: PoolInfo) => !pool.tokenIsCurrency0;

export interface TradeQuote {
  amountIn: bigint;
  amountOut: bigint;
}

/** Tokens received for `ethIn` wei, after taxes. */
export async function quoteBuy(pool: PoolInfo, ethIn: bigint): Promise<TradeQuote> {
  return { amountIn: ethIn, amountOut: await quote(pool, buyDirection(pool), ethIn) };
}

/** ETH (wei) received for `tokensIn`, after taxes. */
export async function quoteSell(pool: PoolInfo, tokensIn: bigint): Promise<TradeQuote> {
  return { amountIn: tokensIn, amountOut: await quote(pool, !buyDirection(pool), tokensIn) };
}

export function minWithSlippage(expected: bigint, slippageBps: bigint): bigint {
  if (slippageBps < 0n || slippageBps > BPS) throw new QuoteError("invalid slippage");
  return (expected * (BPS - slippageBps)) / BPS;
}
