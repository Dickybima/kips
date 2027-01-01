// Quotes for Xeno pools, computed from the pool's price and liquidity. Before
// migration a token trades on one constant-liquidity curve; after migration
// trades swap against the pool's active liquidity. The tax is taken in OKB:
// from what a buyer pays in, and from what a seller receives. Every trade is
// also simulated before the wallet signs, and the slippage limit protects the rest.
import type { PoolInfo, PoolState } from "./read";

export const BPS = 10_000n;
const Q96 = 1n << 96n;

export class QuoteError extends Error {}

export interface TradeQuote {
  amountIn: bigint;
  amountOut: bigint;
}

const taxOf = (amount: bigint, taxBps: number) => (amount * BigInt(Math.round(taxBps * 100))) / 1_000_000n;

/** Tokens out for `quoteIn` of the pair asset, swapping currency0 (OKB) for currency1 (the token). */
export function curveBuy(sqrtP: bigint, liquidity: bigint, quoteIn: bigint): bigint {
  if (quoteIn <= 0n || liquidity <= 0n || sqrtP <= 0n) return 0n;
  const num = liquidity * sqrtP * Q96;
  const den = liquidity * Q96 + quoteIn * sqrtP;
  const sqrtNew = (num + den - 1n) / den; // rounded up, like the pool
  return (liquidity * (sqrtP - sqrtNew)) / Q96;
}

/** Pair asset out for `tokensIn`, swapping currency1 (the token) for currency0 (OKB). */
export function curveSell(sqrtP: bigint, liquidity: bigint, tokensIn: bigint): bigint {
  if (tokensIn <= 0n || liquidity <= 0n || sqrtP <= 0n) return 0n;
  const sqrtNew = sqrtP + (tokensIn * Q96) / liquidity;
  return (liquidity * Q96 * (sqrtNew - sqrtP)) / (sqrtP * sqrtNew);
}

function check(pool: PoolInfo, amount: bigint) {
  if (amount <= 0n) throw new QuoteError("The amount must be above zero.");
  if (amount >= 2n ** 128n) throw new QuoteError("The amount is too large.");
  if (pool.tokenIsCurrency0) throw new QuoteError("This pool is not paired the usual way.");
}

/** Tokens received for `okbIn` wei, after the tax. */
export function quoteBuy(pool: PoolInfo, state: PoolState, okbIn: bigint): TradeQuote {
  check(pool, okbIn);
  let out = curveBuy(state.sqrtPriceX96, state.liquidity, okbIn - taxOf(okbIn, pool.buyTaxBps));
  // A buy that finishes the curve migrates the token; the rest of it trades on
  // the new pool at about the same price, so the curve's tokens are a safe floor.
  if (!state.migrated && out > state.curveTokensLeft) out = state.curveTokensLeft;
  if (out <= 0n) throw new QuoteError("This amount is too small to trade.");
  return { amountIn: okbIn, amountOut: out };
}

/** OKB (wei) received for `tokensIn`, after the tax. */
export function quoteSell(pool: PoolInfo, state: PoolState, tokensIn: bigint): TradeQuote {
  check(pool, tokensIn);
  let gross = curveSell(state.sqrtPriceX96, state.liquidity, tokensIn);
  if (!state.migrated && gross > state.raised) gross = state.raised;
  const out = gross - taxOf(gross, pool.sellTaxBps);
  if (out <= 0n) throw new QuoteError("The curve does not hold enough OKB for this sell yet.");
  return { amountIn: tokensIn, amountOut: out };
}

export function minWithSlippage(expected: bigint, slippageBps: bigint): bigint {
  if (slippageBps < 0n || slippageBps > BPS) throw new QuoteError("invalid slippage");
  return (expected * (BPS - slippageBps)) / BPS;
}
