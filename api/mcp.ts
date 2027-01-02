// Vercel Function: the KIPS MCP server, at https://www.trykips.app/api/mcp
//
// Model Context Protocol over Streamable HTTP, stateless: every POST carries
// one JSON-RPC message (or a batch) and gets a JSON answer. AI clients
// (Claude, Cursor, ...) use it to read KIPS tokens on X Layer, quote
// trades, rank X profiles and prepare launches and trades.
//
// The server never holds keys and never sends a transaction. "prepare_*"
// tools return a KIPS link with everything filled in; the person opens it,
// reviews it and signs in their own wallet.
//
// Vercel Functions cannot import the app's own files at runtime, so the chain
// reads are written out here; npm packages (viem) import fine. Tokens launch
// on Xeno: each starts on a price curve inside a Uniswap v4 pool and migrates
// in the same pool once the curve has raised its target. Quotes are computed
// from the pool's price and liquidity, the same way the KIPS site does.
import { createPublicClient, defineChain, encodeAbiParameters, erc20Abi, formatEther, http, isAddress, keccak256, parseAbi, parseEther, type Address, type Hex } from "viem";

declare const process: { env: Record<string, string | undefined> };

export const SERVER = { name: "kips", title: "KIPS", version: "3.0.0" };
const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SITE = (process.env.VITE_SITE_URL || "https://www.trykips.app").replace(/\/$/, "");
const RPC = process.env.VITE_RPC_URL || "https://rpc.xlayer.tech";
const FACTORY: Address = "0xd8661274b6b7e4c576a18cbd797f7727d73608e4";
const HOOK: Address = "0xe6962a9523ae386c231b195892f0c6cd478ae8ec";
const STATE_VIEW: Address = "0x76fd297e2d437cd7f76d50f01afe6160f86e9990";
/** The official $KIPS on X Layer (launched on Xeno). */
const OFFICIAL = (process.env.VITE_OFFICIAL_TOKEN || "0xDaD294eEC4A853B4a9C6c0FA2912443fbCAb61F3").toLowerCase();
const HIDDEN = new Set<string>([]);
const WAD = 10n ** 18n;
const BPS = 10_000n;
const Q96 = 1n << 96n;
const INITIAL_SUPPLY = 1_000_000_000n * WAD;
const DEAD: Address[] = ["0x000000000000000000000000000000000000dEaD", "0x0000000000000000000000000000000000000000"];
const NATIVE: Address = "0x0000000000000000000000000000000000000000";
const DEFAULT_SLIPPAGE_BPS = 500n;
const TAX_CHOICES = [0.3, 1, 1.5, 2, 2.5, 3];

const xlayer = defineChain({ id: 196, name: "X Layer", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } } });
const client = createPublicClient({
  chain: xlayer,
  batch: { multicall: { batchSize: 4096, wait: 10 } },
  transport: http(RPC, { batch: { batchSize: 10 }, retryCount: 3 }),
});

const factoryAbi = parseAbi([
  "function quotes(address quote) view returns (bool enabled, bool listed, uint8 decimals, uint256 target)",
  "function launchesPaused() view returns (bool)",
  "function creatorOf(address token) view returns (address)",
]);
const hookAbi = parseAbi([
  "struct Launch { address quote; uint24 feePpm; uint24 padFeePpm; int24 startTick; int24 targetTick; bool migrated; address payout; uint128 curveLiquidity; uint128 upperLiquidity; uint128 lowerLiquidity; uint256 creatorFees; }",
  "function launchOf(address token) view returns (Launch)",
  "function progress(address token) view returns (uint160 sqrtPriceX96, uint256 raised, uint256 raiseTarget, uint256 curveTokensLeft, bool migrated)",
  "function poolIdOf(address token) view returns (bytes32)",
]);
const stateViewAbi = parseAbi(["function getLiquidity(bytes32 poolId) view returns (uint128)"]);

export class ToolError extends Error {}

// ---------------------------------------------------------------------------
// Pools (Xeno: the pair asset and the token, no LP fee, tick spacing 10, Xeno's hook)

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

export function poolKeyFor(token: Address, quote: Address): PoolKey {
  const [currency0, currency1] = BigInt(token) < BigInt(quote) ? [token, quote] : [quote, token];
  return { currency0, currency1, fee: 0, tickSpacing: 10, hooks: HOOK };
}

/** OKB per whole token, scaled by 1e18, from a pool's sqrt price. */
export function priceFromSqrt(sqrtPriceX96: bigint, tokenIsCurrency0: boolean): bigint {
  if (sqrtPriceX96 === 0n) return 0n;
  const Q192 = 1n << 192n;
  const sq = sqrtPriceX96 * sqrtPriceX96;
  return tokenIsCurrency0 ? (sq * WAD) / Q192 : (Q192 * WAD) / sq;
}

/** Tokens out for `quoteIn` OKB on constant liquidity (OKB is currency0). */
export function curveBuy(sqrtP: bigint, liquidity: bigint, quoteIn: bigint): bigint {
  if (quoteIn <= 0n || liquidity <= 0n || sqrtP <= 0n) return 0n;
  const num = liquidity * sqrtP * Q96;
  const den = liquidity * Q96 + quoteIn * sqrtP;
  const sqrtNew = (num + den - 1n) / den;
  return (liquidity * (sqrtP - sqrtNew)) / Q96;
}

/** OKB out for `tokensIn` on constant liquidity. */
export function curveSell(sqrtP: bigint, liquidity: bigint, tokensIn: bigint): bigint {
  if (tokensIn <= 0n || liquidity <= 0n || sqrtP <= 0n) return 0n;
  const sqrtNew = sqrtP + (tokensIn * Q96) / liquidity;
  return (liquidity * Q96 * (sqrtNew - sqrtP)) / (sqrtP * sqrtNew);
}

// ---------------------------------------------------------------------------
// KIPS tokens: the site's list of launches, recorded when each one confirms.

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

interface RegistryEntry {
  token: Address;
  block: string;
  name: string;
  symbol: string;
  meta?: Record<string, unknown> | null;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

export function metaFromEntry(e: RegistryEntry): Meta {
  const m = e.meta ?? {};
  const k = m.kips && typeof m.kips === "object" ? (m.kips as Record<string, unknown>) : {};
  return {
    token: e.token,
    name: e.name || str(m.name),
    symbol: e.symbol || str(m.symbol),
    logo: str(m.image),
    about: str(m.description),
    category: str(k.category) || "other",
    kips: true,
    socials: { twitter: str(m.x) || str(m.twitter), telegram: str(m.telegram), discord: str(m.discord), website: str(m.website) },
    block: BigInt(e.block || "0"),
  };
}

let registry: { at: number; agents: Meta[] } | null = null;

/** Every token launched through KIPS on X Layer, newest first, with the official token on top. */
async function kipsTokens(): Promise<Meta[]> {
  if (registry && Date.now() - registry.at < 30_000) return registry.agents;
  const res = await fetch(`${SITE}/api/registry`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new ToolError("The list of KIPS tokens could not be read right now.");
  const { tokens } = (await res.json()) as { tokens?: RegistryEntry[] };
  const list = tokens ?? [];
  // The official token was launched on Xeno itself, so it is not in the KIPS list.
  if (OFFICIAL && !list.some((e) => e.token.toLowerCase() === OFFICIAL)) {
    list.push({
      token: "0xDaD294eEC4A853B4a9C6c0FA2912443fbCAb61F3",
      block: "0",
      name: "Kips",
      symbol: "KIPS",
      meta: { image: "https://i7leazkgysxe8kln.public.blob.vercel-storage.com/launch/w6ZRNUWv30jhMYov.png", description: "Your agent works. Now let it earn. Describe it in one message. KIPS turns it into a token on X Layer in a single transaction, and a fee on every buy and sell pays the agent's own wallet. The more it trades, the more it earns.", x: "https://x.com/trykips", website: SITE, kips: { category: "official" } },
    });
  }
  const agents = list
    .map(metaFromEntry)
    .filter((m) => !HIDDEN.has(m.token.toLowerCase()))
    .sort((a, b) => (isOfficial(a.token) ? -1 : isOfficial(b.token) ? 1 : a.block > b.block ? -1 : a.block < b.block ? 1 : 0));
  registry = { at: Date.now(), agents };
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

/** Name and ticker from the chain, the rest from the KIPS list when KIPS launched it. */
async function readMeta(token: Address): Promise<Meta> {
  const [name, symbol, list] = await Promise.all([
    client.readContract({ address: token, abi: erc20Abi, functionName: "name" }),
    client.readContract({ address: token, abi: erc20Abi, functionName: "symbol" }),
    kipsTokens().catch(() => [] as Meta[]),
  ]);
  const hit = list.find((m) => m.token.toLowerCase() === token.toLowerCase());
  return hit ? { ...hit, name, symbol } : { token, name, symbol, logo: "", about: "", category: null, kips: false, socials: { twitter: "", telegram: "", discord: "", website: "" }, block: 0n };
}

async function readTokenState(token: Address) {
  const launch = await client.readContract({ address: HOOK, abi: hookAbi, functionName: "launchOf", args: [token] }).catch(() => null);
  if (!launch || (launch.startTick === 0 && launch.targetTick === 0)) throw new ToolError(`${token} is not a Xeno token on X Layer.`);
  const [poolId, progress, creator, meta, supply, ...dead] = await Promise.all([
    client.readContract({ address: HOOK, abi: hookAbi, functionName: "poolIdOf", args: [token] }),
    client.readContract({ address: HOOK, abi: hookAbi, functionName: "progress", args: [token] }),
    client.readContract({ address: FACTORY, abi: factoryAbi, functionName: "creatorOf", args: [token] }).catch(() => launch.payout),
    readMeta(token),
    client.readContract({ address: token, abi: erc20Abi, functionName: "totalSupply" }),
    ...DEAD.map((a) => client.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [a] }).catch(() => 0n)),
  ]);
  const key = poolKeyFor(token, launch.quote);
  if (poolIdOf(key).toLowerCase() !== poolId.toLowerCase()) throw new ToolError("This token's pool could not be found.");
  const [sqrtPriceX96, raised, raiseTarget, curveTokensLeft, migrated] = progress;
  const liquidity = migrated
    ? await client.readContract({ address: STATE_VIEW, abi: stateViewAbi, functionName: "getLiquidity", args: [poolId] })
    : launch.curveLiquidity;
  const tokenIsCurrency0 = key.currency0.toLowerCase() === token.toLowerCase();
  const burned = dead.reduce((s, b) => s + b, supply < INITIAL_SUPPLY ? INITIAL_SUPPLY - supply : 0n);
  return {
    meta,
    poolId,
    key,
    tokenIsCurrency0,
    quote: launch.quote,
    creator,
    creatorFeeRecipient: launch.payout,
    taxBps: launch.feePpm / 100,
    creatorFeeBps: (launch.feePpm - launch.padFeePpm) / 100,
    supply,
    sqrtPriceX96,
    liquidity,
    raised,
    raiseTarget,
    curveTokensLeft,
    migrated,
    priceWei: priceFromSqrt(sqrtPriceX96, tokenIsCurrency0),
    burned,
  };
}

type TokenState = Awaited<ReturnType<typeof readTokenState>>;

const taxOf = (x: bigint, taxBps: number) => (x * BigInt(Math.round(taxBps * 100))) / 1_000_000n;

/** Tokens (buy) or OKB (sell) out for an exact input, after the tax. */
function quoteSwap(s: TokenState, side: "buy" | "sell", amountIn: bigint): bigint {
  if (s.quote !== NATIVE || s.tokenIsCurrency0) throw new ToolError("This pool is paired with a token other than OKB; KIPS quotes OKB pairs only.");
  if (side === "buy") {
    let out = curveBuy(s.sqrtPriceX96, s.liquidity, amountIn - taxOf(amountIn, s.taxBps));
    if (!s.migrated && out > s.curveTokensLeft) out = s.curveTokensLeft;
    if (out <= 0n) throw new ToolError("This amount is too small to trade.");
    return out;
  }
  let gross = curveSell(s.sqrtPriceX96, s.liquidity, amountIn);
  if (!s.migrated && gross > s.raised) gross = s.raised;
  const out = gross - taxOf(gross, s.taxBps);
  if (out <= 0n) throw new ToolError("The curve does not hold enough OKB for this sell yet.");
  return out;
}

// ---------------------------------------------------------------------------
// Formatting

/** OKB or token amount as a plain decimal string with at most `dp` decimals. */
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
const tokenArg = { type: "string", description: "A 0x contract address on X Layer, or the ticker of a KIPS token such as ATLAS or $ATLAS." };

export const TOOLS: Tool[] = [
  {
    name: "get_launch_info",
    title: "Launch info",
    description: "How launching a token on KIPS works right now: Xeno on X Layer, launch fee, supply, tax choices and the curve target.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: READ,
    run: async () => {
      const [paused, quote] = await Promise.all([
        client.readContract({ address: FACTORY, abi: factoryAbi, functionName: "launchesPaused" }),
        client.readContract({ address: FACTORY, abi: factoryAbi, functionName: "quotes", args: [NATIVE] }),
      ]);
      return {
        network: "X Layer (chain id 196), paid in OKB",
        launchpad: "Xeno",
        launches_enabled: !paused && quote[0],
        launch_fee_okb: "0",
        supply: "1000000000",
        total_tax_choices: TAX_CHOICES.map((t) => `${t}%`),
        creator_fee: "0.5% to 2% of each trade (2% at a 3% total tax); 0.3% is 'No tax': no creator fee, all to Xeno.",
        curve: `Each token starts on a price curve; at ${amount(quote[3], 2)} OKB raised it migrates in the same Uniswap v4 pool and its liquidity is locked for good.`,
        anti_sniper: "Optional: 30, 60 or 120 seconds during which buys are limited in size.",
        opening_buy: "Optional buy inside the launch, up to 5% of the supply.",
        how: "Use prepare_launch to get a filled-in KIPS link; the user signs the launch in their own wallet.",
      };
    },
  },
  {
    name: "list_agents",
    title: "List KIPS tokens",
    description: "Tokens launched through KIPS on X Layer, newest first, with the official $KIPS token on top once it is live. Filter by category or search by name or ticker.",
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
    description: "Live details of a token on X Layer: price, market cap, tax, creator fee, curve progress, burned supply and links.",
    inputSchema: { type: "object", properties: { token: tokenArg }, required: ["token"], additionalProperties: false },
    annotations: READ,
    run: async (a) => {
      const token = await resolveToken(String(a.token));
      const s = await readTokenState(token);
      return {
        ...summary(s.meta),
        price_okb: amount(s.priceWei, 12),
        market_cap_okb: amount((s.priceWei * s.supply) / WAD, 4),
        pool: s.migrated ? "Uniswap v4 on X Layer (migrated, liquidity locked)" : "Xeno curve on X Layer",
        curve: s.migrated ? "migrated" : `${amount(s.raised, 4)} of ${amount(s.raiseTarget, 4)} OKB raised`,
        tax: `${pct(s.taxBps)} on every buy and sell`,
        creator_fee: pct(s.creatorFeeBps),
        creator: s.creator,
        creator_fee_recipient: s.creatorFeeRecipient,
        burned: amount(s.burned, 0),
        burned_share_of_supply: pct((s.burned * BPS) / INITIAL_SUPPLY),
        share_link: shareUrl(token),
      };
    },
  },
  {
    name: "quote_buy",
    title: "Quote a buy",
    description: "How many tokens an OKB amount buys right now, after the tax, and the minimum at 5% slippage. Read-only; use prepare_trade to get a link the user can sign.",
    inputSchema: {
      type: "object",
      properties: { token: tokenArg, okb: { type: "string", description: "OKB to spend, for example \"0.1\"." } },
      required: ["token", "okb"],
      additionalProperties: false,
    },
    annotations: READ,
    run: async (a) => {
      const token = await resolveToken(String(a.token));
      const okb = parseEth(a.okb, "okb");
      const s = await readTokenState(token);
      const out = quoteSwap(s, "buy", okb);
      return {
        token: summary(s.meta),
        okb_in: amount(okb),
        tokens_out: amount(out, 4),
        min_tokens_out_at_5pct_slippage: amount((out * (BPS - DEFAULT_SLIPPAGE_BPS)) / BPS, 4),
        tax: `${pct(s.taxBps)}, already in the quote`,
      };
    },
  },
  {
    name: "quote_sell",
    title: "Quote a sell",
    description: "How much OKB selling an amount of a token returns right now, after the tax. Read-only.",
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
      const out = quoteSwap(s, "sell", tokens);
      return {
        token: summary(s.meta),
        tokens_in: amount(tokens, 4),
        okb_out: amount(out),
        min_okb_out_at_5pct_slippage: amount((out * (BPS - DEFAULT_SLIPPAGE_BPS)) / BPS),
        tax: `${pct(s.taxBps)}, already in the quote`,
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
    description: "Prepares a KIPS agent-token launch on X Layer (through Xeno) and returns a link with every field filled in. Nothing is sent: the user opens the link, reviews it and signs the launch in their own wallet (gas only; see get_launch_info).",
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
        opening_buy_okb: { type: "string", description: "Optional OKB to buy in the launch transaction (up to 5% of the supply, about 1 OKB), e.g. \"0.1\"." },
        tax_pct: { type: "number", enum: TAX_CHOICES, description: "Total tax on every buy and sell, in percent: 0.3 (no creator fee), 1, 1.5, 2, 2.5 or 3 (default 3, of which 2% goes to the creator)." },
        anti_sniper_seconds: { type: "integer", enum: [0, 30, 60, 120], description: "Optional anti-sniper period that limits buys right after launch (default 0)." },
      },
      required: ["name", "ticker"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (a) => {
      const name = checkText(a.name, "name", LIMITS.name, true)!;
      const ticker = checkText(String(a.ticker ?? "").replace(/^\$/, "").toUpperCase(), "ticker", LIMITS.symbol, true)!;
      if (/\s/.test(ticker)) throw new ToolError("A ticker cannot contain spaces.");
      const buy = a.opening_buy_okb !== undefined && String(a.opening_buy_okb).trim() !== "" ? amount(parseEth(a.opening_buy_okb, "opening_buy_okb")) : undefined;
      const fee = a.tax_pct !== undefined ? Number(a.tax_pct) : undefined;
      if (fee !== undefined && !TAX_CHOICES.includes(fee)) throw new ToolError("tax_pct must be 0.3, 1, 1.5, 2, 2.5 or 3.");
      const guard = a.anti_sniper_seconds !== undefined ? Number(a.anti_sniper_seconds) : undefined;
      if (guard !== undefined && ![0, 30, 60, 120].includes(guard)) throw new ToolError("anti_sniper_seconds must be 0, 30, 60 or 120.");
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
        tax: fee !== undefined ? String(fee) : undefined,
        guard: guard !== undefined ? String(guard) : undefined,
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
        amount: { type: "string", description: "For buy: OKB to spend (\"0.1\"). For sell: tokens to sell (\"1000000\"), a percentage (\"50%\") or \"all\"." },
      },
      required: ["side", "token", "amount"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
    run: async (a) => {
      const side = String(a.side);
      if (side !== "buy" && side !== "sell") throw new ToolError("side must be buy or sell.");
      const token = await resolveToken(String(a.token));
      const meta = await readMeta(token);
      const raw = String(a.amount ?? "").trim().toLowerCase();
      let cmd: string;
      if (side === "buy") {
        cmd = `swap ${amount(parseEth(raw, "amount"))} okb to ${token}`;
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
  "KIPS launches AI-agent tokens on X Layer (chain id 196, paid in OKB) through Xeno: each token starts on a " +
  "price curve and migrates into a locked Uniswap v4 pool at its target, with a 0.3-3% tax on buys and sells. " +
  "Read tools need no wallet. prepare_launch, " +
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
        const text = e instanceof ToolError ? e.message : `X Layer could not be read right now (${e instanceof Error ? e.message.split("\n")[0].slice(0, 160) : "error"}). Try again.`;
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
