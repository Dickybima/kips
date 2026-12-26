import { parseAbi } from "viem";

export { clankerEscrowAbi, clankerFactoryAbi, clankerHookAbi, clankerTokenAbi } from "./clanker-abi";

const poolKey = "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }";

/** Uniswap v4 V4Quoter: simulates a swap through the pool, hook taxes included. */
export const quoterAbi = parseAbi([
  poolKey,
  "struct QuoteExactSingleParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }",
  "function quoteExactInputSingle(QuoteExactSingleParams params) returns (uint256 amountOut, uint256 gasEstimate)",
]);

/** Uniswap v4 StateView: pool price and liquidity. */
export const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)",
]);

/** Uniswap Universal Router. */
export const routerAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);

/** Permit2 allowance transfer, used by the router to take tokens on sells. */
export const permit2Abi = parseAbi([
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);

/** Uniswap v4 errors that the Quoter wraps, to explain a failed quote. */
export const quoterErrorAbi = parseAbi([
  "error UnexpectedRevertBytes(bytes revertData)",
  "error NotEnoughLiquidity(bytes32 poolId)",
]);
