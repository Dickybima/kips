import { erc20Abi, parseAbi } from "viem";

// Xeno's ABIs, as published in its own frontend and checked against the
// contracts on X Layer (xeno.cash/docs/contracts).

export const xenoFactoryAbi = parseAbi([
  "struct LaunchParams { string name; string symbol; string metadataURI; address quote; uint24 feePpm; uint24 padFeePpm; uint256 target; address payout; uint256 openingBuy; uint256 minOpeningTokens; bytes32 salt; uint16 guardSeconds; uint16 holderBps; bool unlistedPair; bytes payoutData; }",
  "function launch(LaunchParams p) payable returns (address token)",
  "function quotes(address quote) view returns (bool enabled, bool listed, uint8 decimals, uint256 target)",
  "function padFeeOf(uint24 feePpm) view returns (uint24 padFeePpm)",
  "function launchesPaused() view returns (bool)",
  "function treasury() view returns (address)",
  "function launchCount() view returns (uint256)",
  "function creatorOf(address token) view returns (address)",
  "function predictToken(address creator, bytes32 salt, string name, string symbol, address quote, uint16 holderBps) view returns (address token)",
  "event Launched(address indexed token, address indexed creator, address indexed quote, bytes32 poolId, address payout, uint24 feePpm, uint24 creatorFeePpm, uint24 padFeePpm, uint256 raiseTarget, string name, string symbol, string metadataURI)",
  "event OpeningBuy(address indexed token, address indexed creator, uint256 quoteIn, uint256 tokensOut)",
  "error LaunchesArePaused()",
  "error QuoteNotAllowed()",
  "error InvalidName()",
  "error InvalidSymbol()",
  "error InvalidMetadata()",
  "error InvalidFeeTier()",
  "error InvalidSettings()",
  "error NoValidAddress()",
  "error OpeningBuyTooLarge(uint256 out, uint256 max)",
  "error OpeningBuySlippage(uint256 out, uint256 min)",
  "error WrongValue()",
]);

export const xenoHookAbi = parseAbi([
  "struct Launch { address quote; uint24 feePpm; uint24 padFeePpm; int24 startTick; int24 targetTick; bool migrated; address payout; uint128 curveLiquidity; uint128 upperLiquidity; uint128 lowerLiquidity; uint256 creatorFees; }",
  "function launchOf(address token) view returns (Launch)",
  "function progress(address token) view returns (uint160 sqrtPriceX96, uint256 raised, uint256 raiseTarget, uint256 curveTokensLeft, bool migrated)",
  "function buyLimit(address token) view returns (bool active, uint256 maxTokens, uint256 maxQuote, uint256 buysFrom, uint256 endsAt)",
  "function poolIdOf(address token) view returns (bytes32)",
  "event Trade(address indexed token, address indexed trader, address sender, bool isBuy, uint256 quoteAmount, uint256 tokenAmount, uint256 creatorFee, uint256 padFee, uint160 sqrtPriceX96, uint256 raised)",
  "error OpeningLimit(uint256 retryAt)",
  "error TooEarly(uint256 allowedAt)",
]);

export const tokenAbi = erc20Abi;

/** Uniswap v4 StateView: pool price and liquidity. */
export const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)",
]);

/** Uniswap Universal Router. */
export const routerAbi = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
  "error ExecutionFailed(uint256 commandIndex, bytes message)",
  "error TransactionDeadlinePassed()",
  "error V4TooLittleReceived(uint256 minAmountOutReceived, uint256 amountReceived)",
]);

/** Permit2 allowance transfer, used by the router to take tokens on sells. */
export const permit2Abi = parseAbi([
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);
