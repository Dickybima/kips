// Vercel Function: the share card for a token, as a 1200x630 PNG.
// GET /api/og?token=0x...
// Everything on the card is read from X Layer when the card is made: the
// token's name and ticker, its Xeno curve or pool price and its burned supply.
// The picture and description come from the KIPS list of launched tokens.
// Vercel Functions cannot import the app's own files at runtime, so the reads
// are written out here; npm packages (viem) import fine.
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import sharp from "sharp";
import { createPublicClient, defineChain, erc20Abi, http, isAddress, parseAbi, type Address } from "viem";

declare const process: { env: Record<string, string | undefined> };

const RPC = process.env.VITE_RPC_URL || "https://rpc.xlayer.tech";
const HOOK: Address = "0xe6962a9523ae386c231b195892f0c6cd478ae8ec";
/** The official $KIPS on X Layer (launched on Xeno). */
const OFFICIAL = (process.env.VITE_OFFICIAL_TOKEN || "0xDaD294eEC4A853B4a9C6c0FA2912443fbCAb61F3").toLowerCase();
/** Its picture and description, as published with its launch on Xeno. */
const OFFICIAL_META: NonNullable<RegistryEntry["meta"]> = { image: "https://i7leazkgysxe8kln.public.blob.vercel-storage.com/launch/w6ZRNUWv30jhMYov.png", description: "Your agent works. Now let it earn. Describe it in one message. KIPS turns it into a token on X Layer in a single transaction, and a fee on every buy and sell pays the agent's own wallet. The more it trades, the more it earns." };
const SITE = (process.env.VITE_SITE_URL || "https://www.trykips.app").replace(/\/$/, "");
const WAD = 10n ** 18n;
const INITIAL_SUPPLY = 1_000_000_000n * WAD;
const DEAD: Address[] = ["0x000000000000000000000000000000000000dEaD", "0x0000000000000000000000000000000000000000"];

const xlayer = defineChain({ id: 196, name: "X Layer", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const client = createPublicClient({ chain: xlayer, transport: http(RPC, { batch: true, retryCount: 2 }) });
const hookAbi = parseAbi([
  "struct Launch { address quote; uint24 feePpm; uint24 padFeePpm; int24 startTick; int24 targetTick; bool migrated; address payout; uint128 curveLiquidity; uint128 upperLiquidity; uint128 lowerLiquidity; uint256 creatorFees; }",
  "function launchOf(address token) view returns (Launch)",
  "function progress(address token) view returns (uint160 sqrtPriceX96, uint256 raised, uint256 raiseTarget, uint256 curveTokensLeft, bool migrated)",
]);

export interface CardData {
  token: Address;
  name: string;
  symbol: string;
  logo: string;
  about: string;
  badge: string;
  /** Market cap in wei of OKB; null when the price is unknown. */
  marketCap: bigint | null;
  buyTaxBps: number;
  sellTaxBps: number;
  burned: bigint;
  raised: bigint;
  raiseTarget: bigint;
  migrated: boolean;
}

/** OKB per whole token, scaled by 1e18, from a pool's sqrt price. */
export function priceFromSqrt(sqrtPriceX96: bigint, tokenIsCurrency0: boolean): bigint {
  if (sqrtPriceX96 === 0n) return 0n;
  const Q192 = 1n << 192n;
  const sq = sqrtPriceX96 * sqrtPriceX96;
  return tokenIsCurrency0 ? (sq * WAD) / Q192 : (Q192 * WAD) / sq;
}

interface RegistryEntry {
  token: string;
  meta?: { image?: unknown; description?: unknown; kips?: { category?: unknown } } | null;
}

/** The KIPS record for a token (picture, description, category), if KIPS launched it. */
async function kipsRecord(token: Address): Promise<RegistryEntry | null> {
  try {
    const res = await fetch(`${SITE}/api/registry`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const { tokens } = (await res.json()) as { tokens?: RegistryEntry[] };
    return tokens?.find((e) => e.token.toLowerCase() === token.toLowerCase()) ?? null;
  } catch {
    return null;
  }
}

export async function readCard(token: Address): Promise<CardData | null> {
  const t = { address: token, abi: erc20Abi } as const;
  const launch = await client.readContract({ address: HOOK, abi: hookAbi, functionName: "launchOf", args: [token] }).catch(() => null);
  if (!launch || (launch.startTick === 0 && launch.targetTick === 0)) return null;
  const [name, symbol, supply, progress, record, ...dead] = await Promise.all([
    client.readContract({ ...t, functionName: "name" }),
    client.readContract({ ...t, functionName: "symbol" }),
    client.readContract({ ...t, functionName: "totalSupply" }),
    client.readContract({ address: HOOK, abi: hookAbi, functionName: "progress", args: [token] }).catch(() => null),
    kipsRecord(token).then((r) => r ?? (OFFICIAL !== "" && token.toLowerCase() === OFFICIAL ? { token, meta: OFFICIAL_META } : null)),
    ...DEAD.map((a) => client.readContract({ ...t, functionName: "balanceOf", args: [a] }).catch(() => 0n)),
  ]);
  const meta = record?.meta ?? null;
  const category = meta?.kips && typeof meta.kips.category === "string" ? meta.kips.category : null;
  const tokenIsCurrency0 = BigInt(token) < BigInt(launch.quote);
  const price = progress ? priceFromSqrt(progress[0], tokenIsCurrency0) : null;
  const burned = dead.reduce((s, b) => s + b, supply < INITIAL_SUPPLY ? INITIAL_SUPPLY - supply : 0n);
  const official = OFFICIAL !== "" && token.toLowerCase() === OFFICIAL;
  const taxBps = launch.feePpm / 100;
  return {
    token,
    name,
    symbol,
    logo: meta && typeof meta.image === "string" ? meta.image : "",
    about: meta && typeof meta.description === "string" ? meta.description : "",
    badge: official ? "OFFICIAL" : category === "profile" ? "X PROFILE" : category ? category.toUpperCase() : record ? "AGENT" : "TOKEN",
    marketCap: price !== null ? (price * supply) / WAD : null,
    buyTaxBps: taxBps,
    sellTaxBps: taxBps,
    burned,
    raised: progress ? progress[1] : 0n,
    raiseTarget: progress ? progress[2] : 0n,
    migrated: progress ? progress[4] : launch.migrated,
  };
}

/** 0.48219 OKB -> "0.4822", 1234.5 -> "1,234.5"; large token counts -> "17.03M". */
export function short(value: bigint, digits = 4): string {
  const n = Number(value) / 1e18;
  if (n >= 1e6) return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(n);
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n < 0.0001) return "0";
  return n.toPrecision(digits).replace(/0+$/, "").replace(/\.$/, "");
}

/** Cuts text to a number of characters on a word boundary. */
export function clip(s: string, max: number): string {
  const one = s.replace(/\s+/g, " ").trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max * 0.6)).trimEnd()}…`;
}

// ---- assets ----

let fonts: Promise<{ name: string; data: ArrayBuffer; weight: 400 | 700; style: "normal" }[]> | null = null;
function loadFonts() {
  fonts ??= Promise.all(
    ([["Regular", 400], ["Bold", 700]] as const).map(async ([file, weight]) => {
      const res = await fetch(`${SITE}/fonts/JetBrainsMono-${file}.ttf`);
      if (!res.ok) throw new Error(`font ${file}: ${res.status}`);
      return { name: "JetBrains Mono", data: await res.arrayBuffer(), weight, style: "normal" as const };
    }),
  ).catch((e) => {
    fonts = null;
    throw e;
  });
  return fonts;
}

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/svg+xml", "image/webp"];

/** Public IPFS gateways, raced: a single gateway is often too slow for a card. */
const IPFS_GATEWAYS = ["https://ipfs.io/ipfs/", "https://dweb.link/ipfs/", "https://w3s.link/ipfs/", "https://gateway.pinata.cloud/ipfs/"];

/** Every URL the logo can be fetched from: one for http(s), one per gateway for ipfs://. */
export function logoSources(raw: string): string[] {
  const url = raw.trim();
  if (url.startsWith("ipfs://")) {
    const path = url.slice(7).replace(/^ipfs\//, "");
    return path ? IPFS_GATEWAYS.map((g) => g + path) : [];
  }
  const gateway = url.match(/^https?:\/\/[^/]+\/ipfs\/(.+)$/i);
  if (gateway) return [...new Set([url, ...IPFS_GATEWAYS.map((g) => g + gateway[1])])];
  return /^https?:\/\//i.test(url) ? [url] : [];
}

async function fetchImage(url: string, signal: AbortSignal): Promise<Uint8Array> {
  const res = await fetch(url, { signal });
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  // Some gateways answer with a generic type; sharp checks the bytes anyway.
  if (!res.ok || !(IMAGE_TYPES.includes(type) || type === "application/octet-stream")) throw new Error(`logo ${res.status} ${type}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > 2_000_000) throw new Error("logo too large");
  return bytes;
}

/** The logo as a PNG data URL, or null when it cannot be fetched or read. */
async function logoData(raw: string): Promise<string | null> {
  const sources = logoSources(raw);
  if (sources.length === 0) return null;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 7000);
  try {
    const bytes = await Promise.any(sources.map((u) => fetchImage(u, stop.signal)));
    stop.abort(); // the first answer wins; drop the slower gateways
    // The rasteriser cannot read WebP (the format KIPS uploads use), so every
    // logo is turned into a small PNG first.
    const png = await sharp(bytes, { animated: false, limitInputPixels: 25_000_000 })
      .resize(336, 336, { fit: "cover" })
      .png()
      .toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---- the card ----

type Node = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, ...children: (Node | string | null | false)[]): Node => ({
  type,
  // The image renderer lays out flexbox only, so every box is a flex box.
  props: { style: { display: "flex", ...style }, children: children.filter((c) => c !== null && c !== false) },
});

// Farcaster purple into Base blue, as in the KIPS logo.
const C = { bg: "#070809", panel: "#0d0f11", line: "#1f2327", fg: "#e9ecef", muted: "#7d858c", accent: "#7b8cff", purple: "#a98bf0", blue: "#3d7bff", fire: "#ff8a2a" };

let mark: Promise<string> | null = null;
/** The KIPS logo, from the site, as a data URL. */
function loadMark(): Promise<string> {
  mark ??= fetch(`${SITE}/logo-192.png`)
    .then(async (res) => {
      if (!res.ok) throw new Error(`logo ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return `data:image/png;base64,${btoa(bin)}`;
    })
    .catch((e) => {
      mark = null;
      throw e;
    });
  return mark;
}

function stat(label: string, value: string, color = C.fg, first = false): Node {
  return h(
    "div",
    { display: "flex", flexDirection: "column", gap: 8, padding: "18px 24px", flex: 1, borderLeft: first ? "none" : `1px solid ${C.line}` },
    h("div", { fontSize: 18, color: C.muted, letterSpacing: 2 }, label.toUpperCase()),
    h("div", { fontSize: 32, fontWeight: 700, color }, value),
  );
}

export function card(d: CardData, logo: string | null, markSrc: string | null = null): Node {
  const initials = d.symbol.slice(0, 2).toUpperCase();
  return h(
    "div",
    {
      width: 1200,
      height: 630,
      background: `radial-gradient(ellipse 60% 70% at 88% 12%, #1a1550 0%, ${C.bg} 62%)`,
      color: C.fg,
      fontFamily: "JetBrains Mono",
    },
    h(
    "div",
    { flex: 1, flexDirection: "column", padding: "48px 60px 40px", minWidth: 0 },
    // header
    h(
      "div",
      { display: "flex", alignItems: "center", justifyContent: "space-between" },
      h(
        "div",
        { display: "flex", alignItems: "center", gap: 16 },
        markSrc
          ? { type: "img", props: { src: markSrc, width: 52, height: 52, style: { borderRadius: 12, border: `1px solid ${C.line}` } } }
          : h("div", { width: 52, height: 52, borderRadius: 12, backgroundImage: `linear-gradient(135deg, ${C.purple}, ${C.blue})` }),
        h("div", { fontSize: 28, fontWeight: 700, letterSpacing: 8 }, "KIPS"),
      ),
      h(
        "div",
        { display: "flex", fontSize: 18, letterSpacing: 3, color: C.purple, border: `1px solid ${C.purple}`, padding: "8px 16px", borderRadius: 6 },
        d.badge,
      ),
    ),
    // identity
    h(
      "div",
      { display: "flex", alignItems: "center", gap: 36, marginTop: 44 },
      logo
        ? { type: "img", props: { src: logo, width: 168, height: 168, style: { borderRadius: 32, border: `2px solid ${C.line}`, objectFit: "cover" } } }
        : h(
            "div",
            { width: 168, height: 168, borderRadius: 32, border: `2px solid ${C.line}`, background: C.panel, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 64, fontWeight: 700, color: C.muted },
            initials,
          ),
      h(
        "div",
        { display: "flex", flexDirection: "column", gap: 10, flex: 1, minWidth: 0 },
        h("div", { fontSize: 64, fontWeight: 700, lineHeight: 1.05 }, clip(d.name, 22)),
        h("div", { fontSize: 36, color: C.accent, fontWeight: 700 }, `$${clip(d.symbol, 16)}`),
        d.about ? h("div", { fontSize: 24, color: C.muted, lineHeight: 1.4, marginTop: 6 }, clip(d.about, 110)) : null,
      ),
    ),
    // stats
    h(
      "div",
      { display: "flex", marginTop: "auto", border: `1px solid ${C.line}`, background: "rgba(13,15,17,0.85)", borderRadius: 10 },
      stat("Market cap", d.marketCap !== null ? `${short(d.marketCap)} OKB` : "—", C.fg, true),
      stat("Tax", d.buyTaxBps === d.sellTaxBps ? `${d.buyTaxBps / 100}%` : `${d.buyTaxBps / 100}% / ${d.sellTaxBps / 100}%`),
      d.burned >= WAD ? stat("Burned", `${short(d.burned)}`, C.fire) : d.migrated ? stat("Pool", "Migrated") : stat("Curve", `${short(d.raised)} / ${short(d.raiseTarget)} OKB`),
    ),
    // footer
    h(
      "div",
      { display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 24, fontSize: 22, color: C.muted },
      h("div", { display: "flex" }, "Live on X Layer"),
      h("div", { display: "flex", color: C.fg, fontWeight: 700 }, "trykips.app"),
    ),
    ),
  );
}

export async function GET(request: Request): Promise<Response> {
  const raw = new URL(request.url).searchParams.get("token") ?? "";
  if (!isAddress(raw)) return new Response("Unknown token.", { status: 404 });
  let data: CardData | null;
  try {
    data = await readCard(raw);
  } catch {
    return new Response("X Layer could not be read.", { status: 502, headers: { "cache-control": "no-store" } });
  }
  if (!data) return new Response("Unknown token.", { status: 404 });
  const [font, logo, markSrc] = await Promise.all([loadFonts(), logoData(data.logo), loadMark().catch(() => null)]);
  const png = await render(card(data, logo, markSrc), font).catch(async () => render(card(data, null, markSrc), font));
  return new Response(new Blob([png as BlobPart], { type: "image/png" }), {
    headers: { "content-type": "image/png", "cache-control": "public, max-age=300, s-maxage=600, stale-while-revalidate=86400" },
  });
}

type Fonts = Awaited<ReturnType<typeof loadFonts>>;

/** Lays the card out as SVG with satori, then rasterises it to PNG with resvg. */
export async function render(node: Node, font: Fonts): Promise<Uint8Array> {
  const svg = await satori(node as never, { width: 1200, height: 630, fonts: font });
  return new Resvg(svg, { fitTo: { mode: "width", value: 1200 } }).render().asPng();
}
