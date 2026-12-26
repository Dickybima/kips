// Vercel Function: the KIPS MCP server, at https://www.trykips.app/api/mcp
//
// Model Context Protocol over Streamable HTTP, stateless: every POST carries
// one JSON-RPC message (or a batch) and gets a JSON answer. AI clients
// (Claude, Cursor, ...) use it to read KIPS tokens on Base, quote
// trades, rank X profiles and prepare launches and trades.
//
// The server never holds keys and never sends a transaction. "prepare_*"
// tools return a KIPS link with everything filled in; the person opens it,
// reviews it and signs in their own wallet.
//
// Vercel Functions cannot import the app's own files at runtime, so the chain
// reads are written out here; npm packages (viem, clanker-sdk) import fine.
// Tokens launch on Clanker v5 and trade in Uniswap v4 pools; quotes come from
// Uniswap's V4Quoter, so the pool's taxes are already in them.
import { TaxLaunchHook_abi, TaxLaunchToken_abi, TaxRWAERC20LaunchpadFactory_abi } from "clanker-sdk/v5";
import { createPublicClient, encodeAbiParameters, formatEther, http, isAddress, keccak256, parseAbi, parseEther, type Address, type Hex } from "viem";
import { base } from "viem/chains";

declare const process: { env: Record<string, string | undefined> };

export const SERVER = { name: "kips", title: "KIPS", version: "2.0.0" };
const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SITE = (process.env.VITE_SITE_URL || "https://www.trykips.app").replace(/\/$/, "");
const RPC = process.env.VITE_RPC_URL || "https://base-rpc.publicnode.com";
const FACTORY: Address = "0x572e88D3cD7f23E4241EB6ceDD96667271bF09A0";
const HOOK: Address = "0x5E320eA6278107968C119942E57d876c5F922AcC";
const QUOTER: Address = "0x0d5e0F971ED27FBfF6c2837bf31316121532048D";
const STATE_VIEW: Address = "0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71";
/** The official $KIPS on Base; empty until it launches there. */
// The official $KIPS on Base; VITE_OFFICIAL_TOKEN can override it.
const OFFICIAL = (process.env.VITE_OFFICIAL_TOKEN || "0x03fDE0DCDE658Fb1b2862aE4f8f521140208cccc").toLowerCase();
const HIDDEN = new Set<string>([]);
/** KIPS moved to Base after this block. */
const KIPS_START_BLOCK = 75_270_000n;
const LOG_RANGE = 49_000n;
const KIPS_TAG = "[kips:1]";
const WAD = 10n ** 18n;
const BPS = 10_000n;
const INITIAL_SUPPLY = 1_000_000_000n * WAD;
const DEAD: Address[] = ["0x000000000000000000000000000000000000dEaD", "0x0000000000000000000000000000000000000000"];
const NATIVE: Address = "0x0000000000000000000000000000000000000000";
const DEFAULT_SLIPPAGE_BPS = 500n;

const client = createPublicClient({
  chain: base,
  batch: { multicall: { batchSize: 4096, wait: 10 } },
  transport: http(RPC, { batch: { batchSize: 10 }, retryCount: 3 }),
});

const factory = { address: FACTORY, abi: TaxRWAERC20LaunchpadFactory_abi } as const;
const hook = { address: HOOK, abi: TaxLaunchHook_abi } as const;
const tokenOf = (token: Address) => ({ address: token, abi: TaxLaunchToken_abi }) as const;
const quoterAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct QuoteExactSingleParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }",
  "function quoteExactInputSingle(QuoteExactSingleParams params) returns (uint256 amountOut, uint256 gasEstimate)",
]);
const stateViewAbi = parseAbi(["function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)"]);

export class ToolError extends Error {}

// ---------------------------------------------------------------------------
// Pools (Clanker v5: no LP fee, the Clanker hook, the factory tick spacing)

export interface PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

export function poolIdOf(key: PoolKey): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
}

export function poolKeyFor(token: Address, quote: Address, poolId: Hex, spacings: number[]): PoolKey | null {
  const [currency0, currency1] = BigInt(token) < BigInt(quote) ? [token, quote] : [quote, token];
  for (const tickSpacing of spacings) {
    const key = { currency0, currency1, fee: 0, tickSpacing, hooks: HOOK };
    if (poolIdOf(key).toLowerCase() === poolId.toLowerCase()) return key;
  }
  return null;
}

/** ETH per whole token, scaled by 1e18, from a pool's sqrt price. */
export function priceFromSqrt(sqrtPriceX96: bigint, tokenIsCurrency0: boolean): bigint {
  if (sqrtPriceX96 === 0n) return 0n;
  const Q192 = 1n << 192n;
  const sq = sqrtPriceX96 * sqrtPriceX96;
  return tokenIsCurrency0 ? (sq * WAD) / Q192 : (Q192 * WAD) / sq;
}

// ---------------------------------------------------------------------------
// Chain reads

interface Meta {
  token: Address;
  name: string;
  symbol: string;
  logo: string;
  about: string;
  category: string | null;
  kips: boolean;
  socials: { twitter: string; telegram: string; discord: string; website: string };
  block: bigint;
}

export function splitDescription(description: string): { about: string; category: string | null } {
  const at = description.lastIndexOf(KIPS_TAG);
  if (at === -1) return { about: description.trim(), category: null };
  try {
    const o = JSON.parse(description.slice(at + KIPS_TAG.length)) as { c?: unknown };
    return { about: description.slice(0, at).trim(), category: typeof o.c === "string" ? o.c : "other" };
  } catch {
    return { about: description.trim(), category: null };
  }
}

const parseJson = (raw: string): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

const PLATFORMS: Record<string, keyof Meta["socials"]> = { x: "twitter", twitter: "twitter", telegram: "telegram", discord: "discord", website: "website" };

async function readMeta(token: Address, block = 0n): Promise<Meta> {
  const t = tokenOf(token);
  const extra = (key: string) => client.readContract({ ...t, functionName: "extraMetadata", args: [key] }).catch(() => "");
  const [name, symbol, image, metadata, context] = await Promise.all([
    client.readContract({ ...t, functionName: "name" }),
    client.readContract({ ...t, functionName: "symbol" }),
    extra("image"),
    extra("metadata"),
    extra("context"),
  ]);
  const meta = parseJson(metadata);
  const socials = { twitter: "", telegram: "", discord: "", website: "" };
  if (Array.isArray(meta.socialMediaUrls)) {
    for (const x of meta.socialMediaUrls as { platform?: unknown; url?: unknown }[]) {
      const key = typeof x?.platform === "string" ? PLATFORMS[x.platform.toLowerCase()] : undefined;
      if (key && typeof x.url === "string" && !socials[key]) socials[key] = x.url;
    }
  }
  const kips = parseJson(context).interface === "KIPS";
  const { about, category } = splitDescription(typeof meta.description === "string" ? meta.description : "");
  return { token, name, symbol, logo: image, about, category: category ?? (kips ? "other" : null), kips, socials, block };
}

/**
 * Token metadata changes rarely, so it is kept for the life of the instance:
 * a Meta for KIPS tokens, null for other tokens. Failed reads are retried on
 * the next request rather than cached.
 */
const metaCache = new Map<string, Meta | null>();
const retry = new Map<string, bigint>();
let registry: { at: number; head: bigint; agents: Meta[] } | null = null;

async function readBatch(batch: [Address, bigint][]): Promise<void> {
  await Promise.all(
    batch.map(async ([token, block]) => {
      try {
        const meta = await readMeta(token, block);
        const keep = meta.kips || (OFFICIAL !== "" && token.toLowerCase() === OFFICIAL);
        metaCache.set(token.toLowerCase(), keep ? meta : null);
        retry.delete(token.toLowerCase());
      } catch {
        retry.set(token.toLowerCase(), block);
      }
    }),
  );
}

/** Every token launched through KIPS on Base, newest first, with the official token on top. */
async function kipsTokens(): Promise<Meta[]> {
  if (registry && Date.now() - registry.at < 60_000) return registry.agents;
  const head = await client.getBlockNumber();
  const floor = registry ? registry.head + 1n : KIPS_START_BLOCK;
  const todo = new Map<string, [Address, bigint]>();
  for (const [key, block] of retry) todo.set(key, [key as Address, block]);
  for (let to = head; to >= floor; to -= LOG_RANGE) {
    const from = to - LOG_RANGE + 1n > floor ? to - LOG_RANGE + 1n : floor;
    const logs = await client.getContractEvents({ ...factory, eventName: "Launched", fromBlock: from, toBlock: to, strict: true });
    for (const l of logs) {
      const token = l.args.token;
      if (!metaCache.has(token.toLowerCase())) todo.set(token.toLowerCase(), [token, l.blockNumber]);
    }
  }
  if (OFFICIAL && !metaCache.get(OFFICIAL)) todo.set(OFFICIAL, [OFFICIAL as Address, 0n]);
  const list = [...todo.values()];
  for (let i = 0; i < list.length; i += 50) await readBatch(list.slice(i, i + 50));
  const agents = [...metaCache.values()]
    .filter((m): m is Meta => m !== null && !HIDDEN.has(m.token.toLowerCase()))
    .sort((a, b) => (isOfficial(a.token) ? -1 : isOfficial(b.token) ? 1 : a.block > b.block ? -1 : a.block < b.block ? 1 : 0));
  registry = { at: Date.now(), head, agents };
  return agents;
}

/** A 0x address, or a ticker of a KIPS token ("$ATLAS", "atlas"). The official token wins its ticker. */
async function resolveToken(input: string): Promise<Address> {
  const s = String(input ?? "").trim();
  if (isAddress(s)) return s;
  const ticker = s.replace(/^\$/, "").toUpperCase();
  if (!ticker) throw new ToolError("Give a token: a 0x contract address or the ticker of a KIPS token.");
  const list = await kipsTokens();
  const hit = list.find((m) => m.symbol.toUpperCase() === ticker);
  if (!hit) throw new ToolError(`No KIPS token with the ticker $${ticker}. Use list_agents to see them, or pass the 0x contract address.`);
  return hit.token;
}

const SPACINGS = [200, 100, 60, 10, 50, 20, 500, 1000, 1];

async function readTokenState(token: Address) {
  const isLaunch = await client.readContract({ ...factory, functionName: "isLaunchToken", args: [token] }).catch(() => false);
  if (!isLaunch) throw new ToolError(`${token} is not a Clanker token on Base.`);
  const t = tokenOf(token);
  const [rights, spacing, meta, supply, ...dead] = await Promise.all([
    client.readContract({ ...factory, functionName: "creatorRights", args: [token] }),
    client.readContract({ ...factory, functionName: "tickSpacing" }).catch(() => 200),
    metaCache.get(token.toLowerCase()) ?? readMeta(token),
    client.readContract({ ...t, functionName: "totalSupply" }),
    ...DEAD.map((a) => client.readContract({ ...t, functionName: "balanceOf", args: [a] }).catch(() => 0n)),
  ]);
  const poolId = rights.poolId;
  const [config, slot0] = await Promise.all([
    client.readContract({ ...hook, functionName: "poolConfig", args: [poolId] }),
    client.readContract({ address: STATE_VIEW, abi: stateViewAbi, functionName: "getSlot0", args: [poolId] }),
  ]);
  const tokenIsCurrency0 = config[1];
  const quote = config[3];
  const key = poolKeyFor(token, quote, poolId, [Number(spacing), ...SPACINGS]);
  if (!key) throw new ToolError("This token's pool could not be found.");
  const tax = config[12];
  const burned = dead.reduce((s, b) => s + b, supply < INITIAL_SUPPLY ? INITIAL_SUPPLY - supply : 0n);
  const priceWei = priceFromSqrt(slot0[0], tokenIsCurrency0);
  return {
    meta,
    poolId,
    key,
    tokenIsCurrency0,
    quote,
    creator: config[4],
    creatorFeeRecipient: config[5],
    launchTime: Number(config[8]),
    buyTaxBps: tax.buyTaxRate / 10_000,
    sellTaxBps: tax.sellTaxRate / 10_000,
    burnShareBps: tax.burnAllocationShare / 10_000,
    supply,
    priceWei,
    burned,
  };
}

type TokenState = Awaited<ReturnType<typeof readTokenState>>;

/** Tokens (buy) or ETH (sell) out for an exact input, through the pool, taxes included. */
async function quoteSwap(s: TokenState, side: "buy" | "sell", amountIn: bigint): Promise<bigint> {
  if (s.quote !== NATIVE) throw new ToolError("This pool is paired with a token other than ETH; KIPS quotes ETH pairs only.");
  const zeroForOne = side === "buy" ? !s.tokenIsCurrency0 : s.tokenIsCurrency0;
  try {
    const { result } = await client.simulateContract({
      address: QUOTER,
      abi: quoterAbi,
      functionName: "quoteExactInputSingle",
      args: [{ poolKey: s.key, zeroForOne, exactAmount: amountIn, hookData: "0x" }],
    });
    return result[0];
  } catch {
    throw new ToolError(side === "sell" ? "The pool does not hold enough ETH for this sell, or the amount is too large." : "This buy cannot be quoted right now.");
  }
}

// ---------------------------------------------------------------------------
// Formatting

/** ETH or token amount as a plain decimal string with at most `dp` decimals. */
export function amount(wei: bigint, dp = 6): string {
  const s = formatEther(wei);
  const [i, f = ""] = s.split(".");
  const frac = f.slice(0, dp).replace(/0+$/, "");
  return frac ? `${i}.${frac}` : i;
}
const pct = (b: bigint | number) => `${(Number(b) / 100).toFixed(2).replace(/\.?0+$/, "")}%`;
const pageUrl = (token: string) => `${SITE}/agent/${token}`;
const shareUrl = (token: string) => `${SITE}/t/${token}`;

function parseEth(raw: unknown, label: string): bigint {
  const s = String(raw ?? "").trim().replace(/,/g, "");
  if (!/^(\d+(\.\d+)?|\.\d+)$/.test(s)) throw new ToolError(`${label} must be a positive number, for example 0.01.`);
  const v = parseEther(s as `${number}`);
  if (v <= 0n) throw new ToolError(`${label} must be above zero.`);
  return v;
}

const isOfficial = (t: string) => OFFICIAL !== "" && t.toLowerCase() === OFFICIAL;

function summary(m: Meta) {
  return {
    address: m.token,
    name: m.name,
    symbol: m.symbol,
    category: isOfficial(m.token) ? "official" : m.category,
    description: m.about,
    logo: m.logo || null,
    x: m.socials.twitter || null,
    website: m.socials.website || null,
    page: pageUrl(m.token),
  };
}

// ---------------------------------------------------------------------------
// X profiles (served by this site's /api/x-profile)

interface XProfile {
  handle: string;
  name: string;
  bio: string;
  avatar: string;
  banner: string;
  followers: number;
  verified: boolean;
}

export function parseHandle(input: unknown): string | null {
  let s = String(input ?? "").trim();
  const url = s.match(/^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/([^/?#\s]+)/i);
  if (url) s = url[1];
  s = s.replace(/^@/, "");
  return /^[A-Za-z0-9_]{1,15}$/.test(s) ? s : null;
}

async function siteJson<T>(path: string): Promise<T> {
  const res = await fetch(`${SITE}${path}`, { signal: AbortSignal.timeout(50_000) });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ToolError(body.error ?? `KIPS answered ${res.status}.`);
  return body;
}

// ---------------------------------------------------------------------------
// Links for the prepare_* tools

/** A site link with query parameters, e.g. https://www.trykips.app/launch?name=Atlas */
export function appLink(page: string, params: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, v);
  const qs = q.toString();
  return `${SITE}/${page}${qs ? `?${qs}` : ""}`;
}

const LIMITS = { name: 64, symbol: 16, logo: 512, description: 1500, social: 256 };
const bytes = (s: string) => new TextEncoder().encode(s).length;

function checkText(value: unknown, label: string, max: number, required = false): string | undefined {
  const s = String(value ?? "").trim();
  if (!s) {
    if (required) throw new ToolError(`${label} is required.`);
    return undefined;
  }
  if (bytes(s) > max) throw new ToolError(`${label} is too long (max ${max} bytes).`);
  return s;
}

function checkUrl(value: unknown, label: string): string | undefined {
  const s = checkText(value, label, LIMITS.social);
  if (!s) return undefined;
  if (!/^(https?:\/\/|ipfs:\/\/)/i.test(s)) throw new ToolError(`${label} must be an https:// or ipfs:// URL.`);
  return s;
}

// ---------------------------------------------------------------------------
// Tools

type Json = Record<string, unknown>;
interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Json;
  annotations: Json;
  run: (args: Json) => Promise<Json>;
}

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const tokenArg = { type: "string", description: "A 0x contract address on Base, or the ticker of a KIPS token such as ATLAS or $ATLAS." };

export const TOOLS: Tool[] = [
  {
    name: "get_launch_info",
    title: "Launch info",
    description: "How launching a token on KIPS works right now: Clanker v5 on Base, launch fee, supply and the allowed trading tax.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: READ,
    run: async () => {
      const [enabled, fee, supply, policy] = await Promise.all([
        client.readContract({ ...factory, functionName: "launchCreationEnabled" }),
        client.readContract({ ...factory, functionName: "nativeLaunchFee" }),
        client.readContract({ ...factory, functionName: "launchSupply" }),
        client.readContract({ ...factory, functionName: "taxPolicy" }),
      ]);
      const b = policy.taxFeeBounds;
      return {
        network: "Base (chain id 8453)",
        launchpad: "Clanker v5",
        launches_enabled: enabled,
        launch_fee_eth: amount(fee),
        supply: amount(supply, 0),
        trading_tax: `${pct(Math.max(b.minimumBuyTaxRate, b.minimumSellTaxRate) / 10_000)} to ${pct(Math.min(b.maximumBuyTaxRate, b.maximumSellTaxRate) / 10_000)} on every buy and sell`,
        tax_split: "Clanker takes 10% of the tax (at least 0.5% and at most 1% of a trade); the rest goes to the creator, minus any share set to burn.",
        liquidity: "The whole supply goes into a Uniswap v4 pool at launch; there is no bonding curve.",
        how: "Use prepare_launch to get a filled-in KIPS link; the user signs the launch in their own wallet.",
      };
    },
  },
  {
    name: "list_agents",
    title: "List KIPS tokens",
    description: "Tokens launched through KIPS on Base, newest first, with the official $KIPS token on top once it is live. Filter by category or search by name or ticker.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", description: "Only this category: assistant, trading, research, social, gaming, infra, other, profile (tokenized X profiles) or official." },
        search: { type: "string", description: "Text to match against the name or ticker." },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      },
      additionalProperties: false,
    },
    annotations: READ,
    run: async (a) => {
      const all = await kipsTokens();
      const cat = String(a.category ?? "").trim().toLowerCase();
      const q = String(a.search ?? "").trim().toLowerCase().replace(/^\$/, "");
      const limit = Math.min(Math.max(Number(a.limit) || 25, 1), 100);
      const hits = all
        .map(summary)
        .filter((t) => !cat || t.category === cat)
        .filter((t) => !q || t.name.toLowerCase().includes(q) || t.symbol.toLowerCase().includes(q));
      return { total: hits.length, tokens: hits.slice(0, limit) };
    },
  },
  {
    name: "get_token",
    title: "Token details",
    description: "Live details of a token on Base: price, market cap, buy and sell tax, burn share, burned supply and links.",
    inputSchema: { type: "object", properties: { token: tokenArg }, required: ["token"], additionalProperties: false },
    annotations: READ,
    run: async (a) => {
      const token = await resolveToken(String(a.token));
      const s = await readTokenState(token);
      return {
        ...summary(s.meta),
        price_eth: amount(s.priceWei, 12),
        market_cap_eth: amount((s.priceWei * s.supply) / WAD, 4),
        pool: "Uniswap v4 on Base (Clanker v5)",
        buy_tax: pct(s.buyTaxBps),
        sell_tax: pct(s.sellTaxBps),
        burned_share_of_tax: pct(s.burnShareBps),
        creator: s.creator,
        tax_recipient: s.creatorFeeRecipient,
        ...(s.launchTime > 0 && { launched_at: new Date(s.launchTime * 1000).toISOString() }),
        burned: amount(s.burned, 0),
        burned_share_of_supply: pct((s.burned * BPS) / INITIAL_SUPPLY),
        share_link: shareUrl(token),
      };
    },
  },
  {
    name: "quote_buy",
    title: "Quote a buy",
    description: "How many tokens an ETH amount buys right now in the token's Uniswap v4 pool, after its tax, and the minimum at 5% slippage. Read-only; use prepare_trade to get a link the user can sign.",
    inputSchema: {
      type: "object",
      properties: { token: tokenArg, eth: { type: "string", description: "ETH to spend, for example \"0.01\"." } },
      required: ["token", "eth"],
      additionalProperties: false,
    },
    annotations: READ,
    run: async (a) => {
      const token = await resolveToken(String(a.token));
      const eth = parseEth(a.eth, "eth");
      const s = await readTokenState(token);
      const out = await quoteSwap(s, "buy", eth);
      return {
        token: summary(s.meta),
        eth_in: amount(eth),
        tokens_out: amount(out, 4),
        min_tokens_out_at_5pct_slippage: amount((out * (BPS - DEFAULT_SLIPPAGE_BPS)) / BPS, 4),
        buy_tax: `${pct(s.buyTaxBps)}, already in the quote`,
      };
    },
  },
  {
    name: "quote_sell",
    title: "Quote a sell",
    description: "How much ETH selling an amount of a token returns right now in its Uniswap v4 pool, after its tax. Read-only.",
    inputSchema: {
      type: "object",
      properties: { token: tokenArg, amount: { type: "string", description: "Tokens to sell, for example \"1000000\"." } },
      required: ["token", "amount"],
      additionalProperties: false,
    },
    annotations: READ,
    run: async (a) => {
      const token = await resolveToken(String(a.token));
      const tokens = parseEth(a.amount, "amount");
      const s = await readTokenState(token);
      const out = await quoteSwap(s, "sell", tokens);
      return {
        token: summary(s.meta),
        tokens_in: amount(tokens, 4),
        eth_out: amount(out),
        min_eth_out_at_5pct_slippage: amount((out * (BPS - DEFAULT_SLIPPAGE_BPS)) / BPS),
        sell_tax: `${pct(s.sellTaxBps)}, already in the quote`,
      };
    },
  },
  {
    name: "top_x_profiles",
    title: "Top X profiles",
    description: "The most-followed accounts on X, ranked by live follower counts, each with a link to tokenize it on KIPS.",
    inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 50, default: 10 } }, additionalProperties: false },
    annotations: READ,
    run: async (a) => {
      const limit = Math.min(Math.max(Number(a.limit) || 10, 1), 50);
      const { profiles } = await siteJson<{ profiles: XProfile[] }>("/api/x-profile?top=1");
      return {
        profiles: profiles.slice(0, limit).map((p, i) => ({
          rank: i + 1,
          handle: p.handle,
          name: p.name,
          followers: p.followers,
          verified: p.verified,
          tokenize_link: appLink("tokenize", { u: p.handle }),
        })),
      };
    },
  },
  {
    name: "get_x_profile",
    title: "X profile",
    description: "A public X profile: name, bio, picture and follower count.",
    inputSchema: {
      type: "object",
      properties: { username: { type: "string", description: "An X username (jack, @jack) or profile link." } },
      required: ["username"],
      additionalProperties: false,
    },
    annotations: READ,
    run: async (a) => {
      const handle = parseHandle(a.username);
      if (!handle) throw new ToolError("That is not a valid X username.");
      const p = await siteJson<XProfile>(`/api/x-profile?u=${encodeURIComponent(handle)}`);
      return { ...p, x: `https://x.com/${p.handle}` };
    },
  },
  {
    name: "tokenize_x_profile",
    title: "Tokenize an X profile",
    description: "Reads an X profile and returns a KIPS link that opens Tokenize X with it loaded: the token takes the profile's name, picture and bio. The user reviews it and signs the launch in their wallet. Anyone can tokenize a public profile; the token is not endorsed by the account unless it launches it.",
    inputSchema: {
      type: "object",
      properties: { username: { type: "string", description: "An X username (jack, @jack) or profile link." } },
      required: ["username"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
    run: async (a) => {
      const handle = parseHandle(a.username);
      if (!handle) throw new ToolError("That is not a valid X username.");
      const p = await siteJson<XProfile>(`/api/x-profile?u=${encodeURIComponent(handle)}`);
      return {
        profile: { handle: p.handle, name: p.name, followers: p.followers, verified: p.verified },
        suggested_ticker: p.handle.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 16),
        link: appLink("tokenize", { u: p.handle }),
        next: "Open the link, check the name and ticker, then press Launch and approve in the wallet.",
      };
    },
  },
  {
    name: "prepare_launch",
    title: "Prepare a launch",
    description: "Prepares a KIPS agent-token launch on Base (Clanker v5) and returns a link with every field filled in. Nothing is sent: the user opens the link, reviews it and signs the launch in their own wallet (gas only today; see get_launch_info).",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Token name, e.g. Atlas." },
        ticker: { type: "string", description: "Ticker without $, e.g. ATLAS. No spaces." },
        description: { type: "string", description: "What the agent does, one or two sentences." },
        category: { type: "string", enum: ["assistant", "trading", "research", "social", "gaming", "infra", "other"] },
        logo_url: { type: "string", description: "https:// or ipfs:// image URL. Optional; the user can also upload one on the page." },
        x: { type: "string", description: "X handle or link." },
        website: { type: "string" },
        telegram: { type: "string" },
        endpoint: { type: "string", description: "The agent's own API, MCP or A2A endpoint URL." },
        initial_buy_eth: { type: "string", description: "Optional ETH to buy in the launch transaction, e.g. \"0.01\"." },
        tax_pct: { type: "number", minimum: 1, maximum: 10, description: "Trading tax on every buy and sell, in percent, 1 to 10 (default 1)." },
        burn_pct: { type: "number", minimum: 0, maximum: 100, description: "Share of each tax to burn, in percent (default 0)." },
      },
      required: ["name", "ticker"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (a) => {
      const name = checkText(a.name, "name", LIMITS.name, true)!;
      const ticker = checkText(String(a.ticker ?? "").replace(/^\$/, "").toUpperCase(), "ticker", LIMITS.symbol, true)!;
      if (/\s/.test(ticker)) throw new ToolError("A ticker cannot contain spaces.");
      const buy = a.initial_buy_eth !== undefined && String(a.initial_buy_eth).trim() !== "" ? amount(parseEth(a.initial_buy_eth, "initial_buy_eth")) : undefined;
      const fee = a.tax_pct !== undefined ? Number(a.tax_pct) : undefined;
      if (fee !== undefined && (!Number.isFinite(fee) || fee < 1 || fee > 10)) throw new ToolError("tax_pct must be between 1 and 10.");
      const burn = a.burn_pct !== undefined ? Number(a.burn_pct) : undefined;
      if (burn !== undefined && (!Number.isFinite(burn) || burn < 0 || burn > 100)) throw new ToolError("burn_pct must be between 0 and 100.");
      const x = a.x ? parseHandle(a.x) ?? undefined : undefined;
      if (a.x && !x) throw new ToolError("x must be an X username or profile link.");
      const params = {
        name,
        ticker,
        about: checkText(a.description, "description", LIMITS.description),
        category: a.category ? String(a.category) : undefined,
        logo: checkUrl(a.logo_url, "logo_url"),
        x: x ? `https://x.com/${x}` : undefined,
        website: checkUrl(a.website, "website"),
        telegram: checkText(a.telegram, "telegram", LIMITS.social),
        endpoint: checkUrl(a.endpoint, "endpoint"),
        buy,
        fee: fee !== undefined ? String(fee) : undefined,
        burn: burn !== undefined ? String(burn) : undefined,
      };
      return {
        link: appLink("launch", params),
        prefilled: Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined)),
        next: "Open the link: KIPS shows the token preview. Press Launch token and approve in the wallet. Nothing is sent until then.",
      };
    },
  },
  {
    name: "prepare_trade",
    title: "Prepare a trade",
    description: "Prepares a buy or sell of a KIPS token and returns a Terminal link with the order typed in. The user reviews the quote, confirms and signs in their own wallet.",
    inputSchema: {
      type: "object",
      properties: {
        side: { type: "string", enum: ["buy", "sell"] },
        token: tokenArg,
        amount: { type: "string", description: "For buy: ETH to spend (\"0.01\"). For sell: tokens to sell (\"1000000\"), a percentage (\"50%\") or \"all\"." },
      },
      required: ["side", "token", "amount"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
    run: async (a) => {
      const side = String(a.side);
      if (side !== "buy" && side !== "sell") throw new ToolError("side must be buy or sell.");
      const token = await resolveToken(String(a.token));
      const meta = metaCache.get(token.toLowerCase()) ?? (await readMeta(token));
      const raw = String(a.amount ?? "").trim().toLowerCase();
      let cmd: string;
      if (side === "buy") {
        cmd = `swap ${amount(parseEth(raw, "amount"))} eth to ${token}`;
      } else if (raw === "all" || raw === "max") {
        cmd = `sell all ${token}`;
      } else if (/^\d+(\.\d+)?%$/.test(raw) && Number(raw.slice(0, -1)) > 0 && Number(raw.slice(0, -1)) <= 100) {
        cmd = `sell ${raw} ${token}`;
      } else {
        cmd = `sell ${amount(parseEth(raw, "amount"), 18)} ${token}`;
      }
      return {
        token: summary(meta),
        command: cmd,
        link: appLink("terminal", { cmd }),
        next: "Open the link and send the command: the Terminal quotes it, then type confirm and approve in the wallet.",
      };
    },
  },
];

// ---------------------------------------------------------------------------
// JSON-RPC / MCP

type RpcId = string | number | null;
interface RpcRequest {
  jsonrpc?: string;
  id?: RpcId;
  method?: string;
  params?: Json;
}

const INSTRUCTIONS =
  "KIPS launches AI-agent tokens on Base (chain id 8453) through Clanker v5: each token trades in a Uniswap v4 " +
  "pool from its first block, with a 1-10% tax on buys and sells. Read tools need no wallet. prepare_launch, " +
  "prepare_trade and tokenize_x_profile never send anything: they return a trykips.app link the user opens and " +
  "signs in their own wallet. Tokens can be named by 0x address or by ticker. " +
  "Agent tokens are high risk; do not present quotes as advice.";

const toJsonText = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2);

export async function handle(msg: RpcRequest): Promise<Json | null> {
  const id = msg.id ?? null;
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return fail(-32600, "Invalid JSON-RPC request.");
  // Notifications (no id) get no answer.
  if (msg.id === undefined) return null;
  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      return ok({
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS.map(({ run: _run, ...t }) => t) });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return fail(-32602, `Unknown tool: ${name}`);
      const args = (msg.params?.arguments ?? {}) as Json;
      try {
        const result = await tool.run(args);
        return ok({ content: [{ type: "text", text: toJsonText(result) }], structuredContent: JSON.parse(toJsonText(result)) });
      } catch (e) {
        const text = e instanceof ToolError ? e.message : `Base could not be read right now (${e instanceof Error ? e.message.split("\n")[0].slice(0, 160) : "error"}). Try again.`;
        return ok({ content: [{ type: "text", text }], isError: true });
      }
    }
    case "resources/list":
      return ok({ resources: [] });
    case "prompts/list":
      return ok({ prompts: [] });
    default:
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, GET, OPTIONS",
  "access-control-allow-headers": "content-type, accept, authorization, mcp-protocol-version, mcp-session-id, last-event-id",
  "access-control-expose-headers": "mcp-session-id",
};

const reply = (body: unknown, status = 200) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" },
  });

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return reply({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error." } }, 400);
  }
  if (Array.isArray(body)) {
    if (body.length === 0) return reply({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Empty batch." } }, 400);
    const out = (await Promise.all(body.map((m) => handle(m as RpcRequest)))).filter((r) => r !== null);
    return out.length ? reply(out) : new Response(null, { status: 202, headers: CORS });
  }
  const out = await handle(body as RpcRequest);
  return out ? reply(out) : new Response(null, { status: 202, headers: CORS });
}

/** No server-to-client stream: this server only answers requests. */
export function GET(): Response {
  return new Response(
    JSON.stringify({ name: "KIPS MCP server", transport: "streamable-http", endpoint: `${SITE}/api/mcp`, docs: `${SITE}/mcp` }),
    { status: 405, headers: { ...CORS, allow: "POST, OPTIONS", "content-type": "application/json" } },
  );
}

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS });
}
