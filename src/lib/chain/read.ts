import { encodeAbiParameters, keccak256, type Address, type Hex } from "viem";
import { stateViewAbi, tokenAbi, xenoFactoryAbi, xenoHookAbi } from "./abi";
import { NATIVE, POOL_FEE, TICK_SPACING, UNISWAP, XENO, publicClient } from "./chain";
import type { AgentProfile } from "../kips/agent";
import { parseMetadata } from "../kips/meta";
import { isHidden } from "../kips/hidden";
import { OFFICIAL_META, isOfficial } from "../kips/official";

const factory = { address: XENO.factory, abi: xenoFactoryAbi } as const;
const hook = { address: XENO.hook, abi: xenoHookAbi } as const;
const tokenContract = (token: Address) => ({ address: token, abi: tokenAbi }) as const;

export const WAD = 10n ** 18n;
/** Xeno writes fees in parts per million (1% = 10,000). */
const PPM_PER_BPS = 100;

// ---------------------------------------------------------------------------
// Launch settings

/** The total taxes Xeno offers, in basis points. 30 is Xeno's "No tax" (0.3%, all to Xeno). */
export const TAX_OPTIONS_BPS = [30, 100, 150, 200, 250, 300] as const;
/** The creator's part of each total tax, in basis points of a trade (xeno.cash/docs/fees). */
export const CREATOR_FEE_BPS: Record<number, number> = { 30: 0, 100: 50, 150: 87.5, 200: 125, 250: 162.5, 300: 200 };
/** Anti-sniper periods Xeno offers, in seconds (0 = off). */
export const GUARD_OPTIONS = [0, 30, 60, 120] as const;
/** The opening buy may take at most 5% of the supply. */
export const MAX_OPENING_SHARE_BPS = 500;

export interface LaunchEnv {
  launchEnabled: boolean;
  /** OKB charged per launch on top of gas: Xeno charges nothing. */
  launchFee: bigint;
  /** Tokens minted per launch. */
  supply: bigint;
  /** OKB the curve raises before the token migrates. */
  raiseTarget: bigint;
  minTaxBps: number;
  maxTaxBps: number;
}

export async function readLaunchEnv(): Promise<LaunchEnv> {
  const [paused, quote] = await Promise.all([
    publicClient.readContract({ ...factory, functionName: "launchesPaused" }),
    publicClient.readContract({ ...factory, functionName: "quotes", args: [NATIVE] }),
  ]);
  return {
    launchEnabled: !paused && quote[0],
    launchFee: 0n,
    supply: INITIAL_SUPPLY,
    raiseTarget: quote[3],
    minTaxBps: TAX_OPTIONS_BPS[0],
    maxTaxBps: TAX_OPTIONS_BPS[TAX_OPTIONS_BPS.length - 1],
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
  /** True when the token was launched through KIPS (its metadata is hosted by KIPS). */
  kips: boolean;
}

const EMPTY_SOCIALS: Socials = { twitter: "", telegram: "", discord: "", website: "", farcaster: "" };

/** KIPS metadata merged with the name and ticker on-chain, which always win. */
export function metaFrom(token: Address, name: string, symbol: string, json: unknown, kips: boolean): TokenMeta {
  const m = parseMetadata(json);
  return {
    token,
    name: name || m.name,
    symbol: symbol || m.symbol,
    logo: m.logo,
    about: m.about,
    profile: m.profile ?? (kips ? { category: "other", skills: [], endpoint: "" } : null),
    socials: { ...EMPTY_SOCIALS, ...m.socials },
    kips,
  };
}

// ---------------------------------------------------------------------------
// KIPS registry: every token launched through KIPS, kept by the site's server.

const SITE = ((import.meta.env ?? {}).VITE_SITE_URL || "").replace(/\/$/, "");

export interface RegistryEntry {
  token: Address;
  creator: Address;
  block: string;
  time: number;
  metadataURI: string;
  name: string;
  symbol: string;
  meta: unknown;
}

let registryCache: { at: number; list: RegistryEntry[] } | null = null;

/** Every token launched through KIPS, newest first. */
export async function readRegistry(fresh = false): Promise<RegistryEntry[]> {
  if (!fresh && registryCache && Date.now() - registryCache.at < 20_000) return registryCache.list;
  const res = await fetch(`${SITE}/api/registry`, { cache: "no-store" });
  if (!res.ok) throw new Error("The list of KIPS agents could not be loaded.");
  const body = (await res.json()) as { tokens?: RegistryEntry[] };
  const list = (body.tokens ?? []).filter((e) => !isHidden(e.token));
  registryCache = { at: Date.now(), list };
  return list;
}

/** Records a confirmed KIPS launch so it shows on Explore; the server checks it on-chain. */
export async function recordLaunch(hash: Hex): Promise<RegistryEntry | null> {
  for (let i = 0; i < 4; i++) {
    const res = await fetch(`${SITE}/api/registry`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hash }),
    }).catch(() => null);
    if (res?.ok) {
      registryCache = null;
      return ((await res.json()) as { token: RegistryEntry }).token;
    }
    if (res && res.status < 500 && res.status !== 404) return null;
    await new Promise((r) => setTimeout(r, 2000));
  }
  return null;
}

export const registryMeta = (e: RegistryEntry): TokenMeta => metaFrom(e.token, e.name, e.symbol, e.meta, true);

export async function readTokenMeta(token: Address): Promise<TokenMeta> {
  const t = tokenContract(token);
  const [name, symbol, list] = await Promise.all([
    publicClient.readContract({ ...t, functionName: "name" }),
    publicClient.readContract({ ...t, functionName: "symbol" }),
    readRegistry().catch(() => [] as RegistryEntry[]),
  ]);
  const entry = list.find((e) => e.token.toLowerCase() === token.toLowerCase());
  if (!entry && isOfficial(token)) return metaFrom(token, name, symbol, OFFICIAL_META, false);
  return metaFrom(token, name, symbol, entry?.meta ?? null, !!entry);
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
  /** Always false here: OKB (the zero address) sorts first. */
  tokenIsCurrency0: boolean;
  quote: Address;
  creator: Address;
  creatorFeeRecipient: Address;
  /** Total tax on every buy and sell, in basis points. */
  buyTaxBps: number;
  sellTaxBps: number;
  /** The creator's part of each trade, in basis points. */
  creatorFeeBps: number;
  /** Xeno pools do not burn part of the tax. */
  burnShareBps: number;
  startTick: number;
  targetTick: number;
  curveLiquidity: bigint;
}

export function poolIdOf(key: PoolKey): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
}

/** A Xeno pool: the pair asset and the token, no LP fee, tick spacing 10, Xeno's hook. */
export function poolKeyFor(token: Address, quote: Address): PoolKey {
  const [currency0, currency1] = BigInt(token) < BigInt(quote) ? [token, quote] : [quote, token];
  return { currency0, currency1, fee: POOL_FEE, tickSpacing: TICK_SPACING, hooks: XENO.hook };
}

const poolCache = new Map<string, PoolInfo>();

/** The token's Xeno pool, or null when the token was not launched on Xeno. */
export async function readPool(token: Address): Promise<PoolInfo | null> {
  const cached = poolCache.get(token.toLowerCase());
  if (cached) return cached;
  const [launch, poolId, creator] = await Promise.all([
    publicClient.readContract({ ...hook, functionName: "launchOf", args: [token] }).catch(() => null),
    publicClient.readContract({ ...hook, functionName: "poolIdOf", args: [token] }).catch(() => null),
    publicClient.readContract({ ...factory, functionName: "creatorOf", args: [token] }).catch(() => null),
  ]);
  // Tokens Xeno did not launch have no pool id and an empty record.
  if (!launch || !poolId || /^0x0+$/.test(poolId) || (launch.startTick === 0 && launch.targetTick === 0)) return null;
  const key = poolKeyFor(token, launch.quote);
  if (poolIdOf(key).toLowerCase() !== poolId.toLowerCase()) throw new Error("Could not find this token's pool.");
  const taxBps = launch.feePpm / PPM_PER_BPS;
  const info: PoolInfo = {
    token,
    poolId,
    key,
    tokenIsCurrency0: key.currency0.toLowerCase() === token.toLowerCase(),
    quote: launch.quote,
    creator: creator ?? launch.payout,
    creatorFeeRecipient: launch.payout,
    buyTaxBps: taxBps,
    sellTaxBps: taxBps,
    creatorFeeBps: (launch.feePpm - launch.padFeePpm) / PPM_PER_BPS,
    burnShareBps: 0,
    startTick: launch.startTick,
    targetTick: launch.targetTick,
    curveLiquidity: launch.curveLiquidity,
  };
  poolCache.set(token.toLowerCase(), info);
  return info;
}

/** OKB per whole token, scaled by 1e18, from the pool's sqrt price. */
export function priceFromSqrt(sqrtPriceX96: bigint, tokenIsCurrency0: boolean): bigint {
  if (sqrtPriceX96 === 0n) return 0n;
  const Q192 = 1n << 192n;
  const sq = sqrtPriceX96 * sqrtPriceX96;
  // sqrtPriceX96^2 / 2^192 is currency1 per currency0 (both 18 decimals here).
  return tokenIsCurrency0 ? (sq * WAD) / Q192 : (Q192 * WAD) / sq;
}

export interface PoolState {
  sqrtPriceX96: bigint;
  priceWei: bigint;
  supply: bigint;
  marketCap: bigint;
  /** Liquidity trades swap against right now: the curve's, or the pool's after migration. */
  liquidity: bigint;
  /** OKB raised on the curve and the amount that triggers migration. */
  raised: bigint;
  raiseTarget: bigint;
  curveTokensLeft: bigint;
  migrated: boolean;
  buyTaxBps: number;
  sellTaxBps: number;
}

export async function readPoolState(pool: PoolInfo): Promise<PoolState> {
  const [p, supply] = await Promise.all([
    publicClient.readContract({ ...hook, functionName: "progress", args: [pool.token] }),
    publicClient.readContract({ ...tokenContract(pool.token), functionName: "totalSupply" }),
  ]);
  const [sqrtPriceX96, raised, raiseTarget, curveTokensLeft, migrated] = p;
  const liquidity = migrated
    ? await publicClient.readContract({ address: UNISWAP.stateView, abi: stateViewAbi, functionName: "getLiquidity", args: [pool.poolId] })
    : pool.curveLiquidity;
  const priceWei = priceFromSqrt(sqrtPriceX96, pool.tokenIsCurrency0);
  return {
    sqrtPriceX96,
    priceWei,
    supply,
    marketCap: (priceWei * supply) / WAD,
    liquidity,
    raised,
    raiseTarget,
    curveTokensLeft,
    migrated,
    buyTaxBps: pool.buyTaxBps,
    sellTaxBps: pool.sellTaxBps,
  };
}

/** The anti-sniper limit on buys, when one is running. */
export async function readBuyLimit(token: Address): Promise<{ active: boolean; maxTokens: bigint; maxQuote: bigint; endsAt: number }> {
  const [active, maxTokens, maxQuote, , endsAt] = await publicClient.readContract({ ...hook, functionName: "buyLimit", args: [token] });
  return { active, maxTokens, maxQuote, endsAt: Number(endsAt) };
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

export interface CardStats {
  marketCap: bigint;
  priceWei: bigint;
  buyTaxBps: number;
  sellTaxBps: number;
  burnShareBps: number;
  creatorFeeRecipient: Address;
  raised: bigint;
  raiseTarget: bigint;
  migrated: boolean;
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
    raised: s.raised,
    raiseTarget: s.raiseTarget,
    migrated: s.migrated,
  };
}

// ---------------------------------------------------------------------------
// Burns

/** Addresses tokens are sent to when they are burned. */
export const BURN_ADDRESSES: Address[] = ["0x000000000000000000000000000000000000dEaD", NATIVE];
/** Xeno mints 1B tokens (18 decimals) per launch. */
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
