import { encodeAbiParameters, keccak256, type Address, type Hex } from "viem";
import { clankerFactoryAbi, clankerHookAbi, clankerTokenAbi, stateViewAbi } from "./abi";
import { CLANKER, KIPS_INTERFACE, KIPS_START_BLOCK, LOG_RANGE, NATIVE, UNISWAP, publicClient } from "./chain";
import { decodeDescription, type AgentProfile } from "../kips/agent";
import { isHidden } from "../kips/hidden";

const factory = { address: CLANKER.factory, abi: clankerFactoryAbi } as const;
const hook = { address: CLANKER.hook, abi: clankerHookAbi } as const;
const tokenContract = (token: Address) => ({ address: token, abi: clankerTokenAbi }) as const;

/** Clanker stores taxes and shares at 1e6 per 1% (100% = 1e8). */
const RATE_PER_BPS = 10_000;
/** Live fee rates from the hook use 1e24 for 100%. */
const LIVE_RATE_PER_BPS = 10n ** 20n;

export const WAD = 10n ** 18n;

// ---------------------------------------------------------------------------
// Launch settings

export interface LaunchEnv {
  launchEnabled: boolean;
  /** ETH the factory charges per launch, on top of gas. */
  launchFee: bigint;
  /** Tokens minted per launch; all of it goes into the pool. */
  supply: bigint;
  minTaxBps: number;
  maxTaxBps: number;
}

export async function readLaunchEnv(): Promise<LaunchEnv> {
  const [launchEnabled, launchFee, supply, policy] = await Promise.all([
    publicClient.readContract({ ...factory, functionName: "launchCreationEnabled" }),
    publicClient.readContract({ ...factory, functionName: "nativeLaunchFee" }),
    publicClient.readContract({ ...factory, functionName: "launchSupply" }),
    publicClient.readContract({ ...factory, functionName: "taxPolicy" }),
  ]);
  const b = policy.taxFeeBounds;
  return {
    launchEnabled,
    launchFee,
    supply,
    minTaxBps: Math.max(b.minimumBuyTaxRate, b.minimumSellTaxRate) / RATE_PER_BPS,
    maxTaxBps: Math.min(b.maximumBuyTaxRate, b.maximumSellTaxRate) / RATE_PER_BPS,
  };
}

// ---------------------------------------------------------------------------
// Token metadata

export interface Socials {
  twitter: string;
  telegram: string;
  discord: string;
  website: string;
  farcaster: string;
}

export interface TokenMeta {
  token: Address;
  name: string;
  symbol: string;
  logo: string;
  about: string;
  /** The KIPS agent profile; set for every token launched through KIPS. */
  profile: AgentProfile | null;
  socials: Socials;
  /** True when the token was launched through KIPS (Clanker context interface "KIPS"). */
  kips: boolean;
}

const parseJson = (raw: string): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

const PLATFORMS: Record<string, keyof Socials> = {
  x: "twitter",
  twitter: "twitter",
  telegram: "telegram",
  tg: "telegram",
  discord: "discord",
  website: "website",
  web: "website",
  site: "website",
  farcaster: "farcaster",
  warpcast: "farcaster",
};

/** Turns Clanker's extraMetadata values into KIPS token metadata. */
export function parseTokenMeta(
  token: Address,
  name: string,
  symbol: string,
  image: string,
  metadata: string,
  context: string,
): TokenMeta {
  const meta = parseJson(metadata) ?? {};
  const ctx = parseJson(context) ?? {};
  const socials: Socials = { twitter: "", telegram: "", discord: "", website: "", farcaster: "" };
  if (Array.isArray(meta.socialMediaUrls)) {
    for (const s of meta.socialMediaUrls as unknown[]) {
      if (!s || typeof s !== "object") continue;
      const { platform, url } = s as { platform?: unknown; url?: unknown };
      const key = typeof platform === "string" ? PLATFORMS[platform.toLowerCase()] : undefined;
      if (key && typeof url === "string" && !socials[key]) socials[key] = url;
    }
  }
  const kips = ctx.interface === KIPS_INTERFACE;
  const { about, profile } = decodeDescription(typeof meta.description === "string" ? meta.description : "");
  return {
    token,
    name,
    symbol,
    logo: image,
    about,
    profile: profile ?? (kips ? { category: "other", skills: [], endpoint: "" } : null),
    socials,
    kips,
  };
}

export async function readTokenMeta(token: Address): Promise<TokenMeta> {
  const t = tokenContract(token);
  const extra = (key: string) => publicClient.readContract({ ...t, functionName: "extraMetadata", args: [key] }).catch(() => "");
  const [name, symbol, image, metadata, context] = await Promise.all([
    publicClient.readContract({ ...t, functionName: "name" }),
    publicClient.readContract({ ...t, functionName: "symbol" }),
    extra("image"),
    extra("metadata"),
    extra("context"),
  ]);
  return parseTokenMeta(token, name, symbol, image, metadata, context);
}

// ---------------------------------------------------------------------------
// Pools

export interface PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

export interface PoolInfo {
  token: Address;
  poolId: Hex;
  key: PoolKey;
  tokenIsCurrency0: boolean;
  quote: Address;
  creator: Address;
  creatorFeeRecipient: Address;
  buyTaxBps: number;
  sellTaxBps: number;
  /** Share of each tax that is burned, in basis points of the tax. */
  burnShareBps: number;
  creatorShareBps: number;
  launchTime: number;
  antiSnipeWindow: number;
}

export function poolIdOf(key: PoolKey): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
}

/** Rebuilds the pool key: Clanker pools have no LP fee, the hook, and the factory tick spacing. */
export function poolKeyFor(token: Address, quote: Address, poolId: Hex, spacings: number[]): PoolKey | null {
  const [currency0, currency1] = BigInt(token) < BigInt(quote) ? [token, quote] : [quote, token];
  for (const tickSpacing of spacings) {
    const key = { currency0, currency1, fee: 0, tickSpacing, hooks: CLANKER.hook };
    if (poolIdOf(key).toLowerCase() === poolId.toLowerCase()) return key;
  }
  return null;
}

const SPACINGS = [200, 100, 60, 10, 50, 20, 500, 1000, 1];
const poolCache = new Map<string, PoolInfo>();

/** The token's Clanker v5 pool, or null when the token was not launched on Clanker v5. */
export async function readPool(token: Address): Promise<PoolInfo | null> {
  const cached = poolCache.get(token.toLowerCase());
  if (cached) return cached;
  const isLaunch = await publicClient.readContract({ ...factory, functionName: "isLaunchToken", args: [token] }).catch(() => false);
  if (!isLaunch) return null;
  const [rights, spacing] = await Promise.all([
    publicClient.readContract({ ...factory, functionName: "creatorRights", args: [token] }),
    publicClient.readContract({ ...factory, functionName: "tickSpacing" }).catch(() => 200),
  ]);
  const poolId = rights.poolId;
  const c = await publicClient.readContract({ ...hook, functionName: "poolConfig", args: [poolId] });
  const key = poolKeyFor(token, c[3], poolId, [Number(spacing), ...SPACINGS]);
  if (!key) throw new Error("Could not find this token's pool.");
  const tax = c[12];
  const info: PoolInfo = {
    token,
    poolId,
    key,
    tokenIsCurrency0: c[1],
    quote: c[3],
    creator: c[4],
    creatorFeeRecipient: c[5],
    buyTaxBps: tax.buyTaxRate / RATE_PER_BPS,
    sellTaxBps: tax.sellTaxRate / RATE_PER_BPS,
    burnShareBps: tax.burnAllocationShare / RATE_PER_BPS,
    creatorShareBps: tax.creatorAllocationShare / RATE_PER_BPS,
    launchTime: Number(c[8]),
    antiSnipeWindow: Number(c[7].windowSeconds),
  };
  poolCache.set(token.toLowerCase(), info);
  return info;
}

/** ETH per whole token, scaled by 1e18, from the pool's sqrt price. */
export function priceFromSqrt(sqrtPriceX96: bigint, tokenIsCurrency0: boolean): bigint {
  if (sqrtPriceX96 === 0n) return 0n;
  const Q192 = 1n << 192n;
  const sq = sqrtPriceX96 * sqrtPriceX96;
  // sqrtPriceX96^2 / 2^192 is currency1 per currency0 (both 18 decimals here).
  return tokenIsCurrency0 ? (sq * WAD) / Q192 : (Q192 * WAD) / sq;
}

export interface PoolState {
  priceWei: bigint;
  supply: bigint;
  marketCap: bigint;
  liquidity: bigint;
  /** Taxes paid right now, including the anti-snipe surcharge in the first seconds. */
  buyTaxBps: number;
  sellTaxBps: number;
}

export async function readPoolState(pool: PoolInfo): Promise<PoolState> {
  const [slot0, liquidity, supply, buyRates, sellRates] = await Promise.all([
    publicClient.readContract({ address: UNISWAP.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [pool.poolId] }),
    publicClient.readContract({ address: UNISWAP.stateView, abi: stateViewAbi, functionName: "getLiquidity", args: [pool.poolId] }),
    publicClient.readContract({ ...tokenContract(pool.token), functionName: "totalSupply" }),
    publicClient.readContract({ ...hook, functionName: "effectiveFeeRates", args: [pool.poolId, true] }).catch(() => null),
    publicClient.readContract({ ...hook, functionName: "effectiveFeeRates", args: [pool.poolId, false] }).catch(() => null),
  ]);
  const priceWei = priceFromSqrt(slot0[0], pool.tokenIsCurrency0);
  const live = (r: typeof buyRates, fallback: number) => (r ? Number((r[0].quoteRate + r[0].surchargeRate) / LIVE_RATE_PER_BPS) : fallback);
  return {
    priceWei,
    supply,
    marketCap: (priceWei * supply) / WAD,
    liquidity,
    buyTaxBps: live(buyRates, pool.buyTaxBps),
    sellTaxBps: live(sellRates, pool.sellTaxBps),
  };
}

export async function readBalances(token: Address, account: Address) {
  const [eth, tokens, supply] = await Promise.all([
    publicClient.getBalance({ address: account }),
    publicClient.readContract({ ...tokenContract(token), functionName: "balanceOf", args: [account] }),
    publicClient.readContract({ ...tokenContract(token), functionName: "totalSupply" }),
  ]);
  return { eth, tokens, supply };
}

// ---------------------------------------------------------------------------
// Explore

export interface LaunchLog {
  token: Address;
  poolId: Hex;
  creator: Address;
  blockNumber: bigint;
}

/**
 * Clanker v5 launches between `floor` and `toBlock`, newest first. The RPC
 * answers at most LOG_RANGE blocks per query, so the range is walked in windows.
 */
export async function scanLaunches(toBlock: bigint, floor = KIPS_START_BLOCK): Promise<LaunchLog[]> {
  const out: LaunchLog[] = [];
  for (let to = toBlock; to >= floor; to -= LOG_RANGE) {
    const from = to - LOG_RANGE + 1n > floor ? to - LOG_RANGE + 1n : floor;
    const logs = await publicClient.getContractEvents({ ...factory, eventName: "Launched", fromBlock: from, toBlock: to, strict: true });
    for (const l of logs.reverse()) {
      out.push({ token: l.args.token, poolId: l.args.poolId, creator: l.args.originalCreator, blockNumber: l.blockNumber });
    }
  }
  return out;
}

export interface AgentLaunch {
  meta: TokenMeta;
  poolId: Hex;
  creator: Address;
  block: bigint;
}

/**
 * Finds tokens launched through KIPS: Clanker v5 launches on Base since KIPS
 * moved there whose context names KIPS. Each agent is reported through
 * `onFound` as soon as it is read.
 */
export async function scanAgents(
  toBlock: bigint,
  opts: {
    floor?: bigint;
    readMeta?: (token: Address) => Promise<TokenMeta>;
    onProgress?: (checked: number) => void;
    onFound?: (agent: AgentLaunch) => void;
  } = {},
): Promise<{ agents: AgentLaunch[]; checked: number }> {
  const readMeta = opts.readMeta ?? readTokenMeta;
  const logs = await scanLaunches(toBlock, opts.floor ?? KIPS_START_BLOCK);
  const agents: AgentLaunch[] = [];
  let checked = 0;
  for (let i = 0; i < logs.length; i += 50) {
    const batch = logs.slice(i, i + 50);
    const metas = await Promise.all(batch.map((l) => readMeta(l.token).catch(() => null)));
    batch.forEach((l, j) => {
      const meta = metas[j];
      if (!meta?.kips || isHidden(l.token)) return;
      const agent = { meta, poolId: l.poolId, creator: l.creator, block: l.blockNumber };
      agents.push(agent);
      opts.onFound?.(agent);
    });
    checked += batch.length;
    opts.onProgress?.(checked);
  }
  return { agents, checked };
}

export interface CardStats {
  marketCap: bigint;
  priceWei: bigint;
  buyTaxBps: number;
  sellTaxBps: number;
  burnShareBps: number;
  creatorFeeRecipient: Address;
}

export async function readCardStats(token: Address): Promise<CardStats | null> {
  const pool = await readPool(token);
  if (!pool) return null;
  const s = await readPoolState(pool);
  return {
    marketCap: s.marketCap,
    priceWei: s.priceWei,
    buyTaxBps: pool.buyTaxBps,
    sellTaxBps: pool.sellTaxBps,
    burnShareBps: pool.burnShareBps,
    creatorFeeRecipient: pool.creatorFeeRecipient,
  };
}

// ---------------------------------------------------------------------------
// Burns

/** Addresses tokens are sent to when they are burned. */
export const BURN_ADDRESSES: Address[] = ["0x000000000000000000000000000000000000dEaD", NATIVE];
/** Clanker v5 mints 1B tokens (18 decimals) per launch. */
export const INITIAL_SUPPLY = 1_000_000_000n * WAD;

export interface BurnStats {
  /** Tokens sent to a burn address plus any destroyed outright. */
  burned: bigint;
  /** Burned share of the initial supply, in basis points. */
  bps: bigint;
}

export async function readBurned(token: Address): Promise<BurnStats> {
  const t = tokenContract(token);
  const [supply, ...held] = await Promise.all([
    publicClient.readContract({ ...t, functionName: "totalSupply" }),
    ...BURN_ADDRESSES.map((a) => publicClient.readContract({ ...t, functionName: "balanceOf", args: [a] })),
  ]);
  const destroyed = supply < INITIAL_SUPPLY ? INITIAL_SUPPLY - supply : 0n;
  const burned = held.reduce((s, b) => s + b, destroyed);
  return { burned, bps: (burned * 10_000n) / INITIAL_SUPPLY };
}

export interface BurnTx {
  hash: Hex;
  blockNumber: bigint;
  amount: bigint;
  timestamp: number | null;
}

/** Transfers of `token` into a burn address since `fromBlock`, newest first. */
export async function readBurnHistory(token: Address, fromBlock = KIPS_START_BLOCK): Promise<BurnTx[]> {
  const head = await publicClient.getBlockNumber();
  const windows: [bigint, bigint][] = [];
  for (let b = fromBlock; b <= head; b += LOG_RANGE) windows.push([b, b + LOG_RANGE - 1n > head ? head : b + LOG_RANGE - 1n]);
  const transfer = {
    type: "event",
    name: "Transfer",
    inputs: [
      { name: "from", type: "address", indexed: true },
      { name: "to", type: "address", indexed: true },
      { name: "value", type: "uint256", indexed: false },
    ],
  } as const;
  // One burn address per query: the RPC limits wide topic filters.
  const logs = (
    await Promise.all(
      windows.flatMap(([from, to]) =>
        BURN_ADDRESSES.map((burn) =>
          publicClient.getLogs({ address: token, event: transfer, args: { to: burn }, fromBlock: from, toBlock: to }),
        ),
      ),
    )
  ).flat();
  const txs: BurnTx[] = logs
    .filter((l) => l.transactionHash && l.args.value)
    .map((l) => ({ hash: l.transactionHash!, blockNumber: l.blockNumber!, amount: l.args.value!, timestamp: null }))
    .sort((a, b) => (a.blockNumber > b.blockNumber ? -1 : 1));
  await Promise.all(
    txs.slice(0, 20).map(async (t) => {
      try {
        t.timestamp = Number((await publicClient.getBlock({ blockNumber: t.blockNumber })).timestamp);
      } catch {
        // the date is a nicety
      }
    }),
  );
  return txs;
}
