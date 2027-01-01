// Vercel Function: the list of tokens launched through KIPS on X Layer.
//
//   POST /api/registry { hash }  records a launch after checking its receipt on X Layer
//   GET  /api/registry           every KIPS token, newest first, with its metadata
//
// X Layer's public RPC reads logs over 100 blocks at most, so the site cannot
// scan the chain for its launches the way it did on Base. Instead each launch
// made through KIPS is recorded here once it is confirmed. A record is only kept
// when the receipt holds Xeno's Launched event with a KIPS metadataURI, so
// nobody can list a token KIPS did not launch.
import { get, list, put } from "@vercel/blob";
import { createPublicClient, defineChain, http, parseAbi, parseEventLogs, type Address, type Hex } from "viem";

declare const process: { env: Record<string, string | undefined> };

const SITE = (process.env.VITE_SITE_URL || "https://www.trykips.app").replace(/\/$/, "");
const RPC = process.env.VITE_RPC_URL || "https://rpc.xlayer.tech";
const FACTORY = "0xd8661274b6b7e4c576a18cbd797f7727d73608e4";

const xlayer = defineChain({
  id: 196,
  name: "X Layer",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
const client = createPublicClient({ chain: xlayer, transport: http(RPC, { retryCount: 2 }) });

const launchedAbi = parseAbi([
  "event Launched(address indexed token, address indexed creator, address indexed quote, bytes32 poolId, address payout, uint24 feePpm, uint24 creatorFeePpm, uint24 padFeePpm, uint256 raiseTarget, string name, string symbol, string metadataURI)",
]);

// Same lookup as upload.ts; a Vercel Function cannot import another function file.
function blobAuth(env = process.env): { token: string } | { storeId: string } | Record<string, never> {
  for (const [key, value] of Object.entries(env)) {
    if (value && (key === "BLOB_READ_WRITE_TOKEN" || (key.endsWith("READ_WRITE_TOKEN") && value.startsWith("vercel_blob_rw_")))) return { token: value };
  }
  for (const [key, value] of Object.entries(env)) {
    if (value && (key === "BLOB_STORE_ID" || (key.endsWith("STORE_ID") && value.startsWith("store_")))) return { storeId: value };
  }
  return {};
}
const isPrivateStoreError = (message: string) => /private access|public access on a private store/i.test(message);

async function readBlobText(pathname: string): Promise<string | null> {
  for (const access of ["private", "public"] as const) {
    try {
      const found = await get(pathname, { access, ...blobAuth() });
      if (found && found.statusCode === 200 && found.stream) return await new Response(found.stream).text();
    } catch {
      // try the other access mode
    }
  }
  return null;
}

async function writeBlob(pathname: string, text: string) {
  const options = { contentType: "application/json", addRandomSuffix: false, allowOverwrite: true, ...blobAuth() };
  try {
    await put(pathname, text, { ...options, access: "public" });
  } catch (err) {
    if (!(err instanceof Error) || !isPrivateStoreError(err.message)) throw err;
    await put(pathname, text, { ...options, access: "private" });
  }
}

const json = (body: unknown, status = 200, cache = "no-store") =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": cache, "access-control-allow-origin": "*" },
  });

export interface Entry {
  token: Address;
  creator: Address;
  block: string;
  time: number;
  hash: Hex;
  metadataURI: string;
  name: string;
  symbol: string;
  meta: unknown;
}

/** The id of a KIPS metadata file in a metadataURI, or null when the URI is not one of ours. */
export function kipsMetaId(uri: string, site = SITE): string | null {
  const hosts = new Set([site, site.replace("://www.", "://"), site.replace("://", "://www.")]);
  for (const h of hosts) {
    const m = uri.startsWith(`${h}/api/meta/`) ? uri.slice(`${h}/api/meta/`.length) : null;
    if (m && /^[A-Za-z0-9]{16}$/.test(m)) return m;
  }
  return null;
}

async function record(hash: Hex): Promise<Entry | string> {
  const receipt = await client.getTransactionReceipt({ hash }).catch(() => null);
  if (!receipt) return "not-found";
  if (receipt.status !== "success") return "That transaction did not succeed.";
  const [log] = parseEventLogs({ abi: launchedAbi, eventName: "Launched", logs: receipt.logs }).filter((l) => l.address.toLowerCase() === FACTORY);
  if (!log) return "That transaction is not a Xeno launch.";
  const id = kipsMetaId(log.args.metadataURI);
  if (!id) return "That token was not launched through KIPS.";
  const metaText = await readBlobText(`meta/${id}.json`);
  const block = await client.getBlock({ blockNumber: receipt.blockNumber }).catch(() => null);
  const entry: Entry = {
    token: log.args.token,
    creator: log.args.creator,
    block: receipt.blockNumber.toString(),
    time: block ? Number(block.timestamp) : Math.floor(Date.now() / 1000),
    hash,
    metadataURI: log.args.metadataURI,
    name: log.args.name,
    symbol: log.args.symbol,
    meta: metaText ? JSON.parse(metaText) : null,
  };
  await writeBlob(`registry/${entry.token.toLowerCase()}.json`, JSON.stringify(entry));
  cache = null;
  return entry;
}

let cache: { at: number; tokens: Entry[] } | null = null;

async function all(): Promise<Entry[]> {
  if (cache && Date.now() - cache.at < 15_000) return cache.tokens;
  const paths: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: "registry/", cursor, limit: 1000, ...blobAuth() });
    paths.push(...page.blobs.map((b) => b.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  const entries = (
    await Promise.all(
      paths.map(async (p) => {
        const text = await readBlobText(p);
        try {
          return text ? (JSON.parse(text) as Entry) : null;
        } catch {
          return null;
        }
      }),
    )
  ).filter((e): e is Entry => e !== null);
  entries.sort((a, b) => (BigInt(a.block) > BigInt(b.block) ? -1 : 1));
  cache = { at: Date.now(), tokens: entries };
  return entries;
}

export async function GET(): Promise<Response> {
  try {
    return json({ tokens: await all() }, 200, "public, max-age=0, s-maxage=10, stale-while-revalidate=60");
  } catch (err) {
    console.error("registry list failed:", err instanceof Error ? err.message : err);
    return json({ tokens: [], error: "The list could not be read." }, 502);
  }
}

export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { hash?: unknown } | null;
  const hash = typeof body?.hash === "string" ? body.hash : "";
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return json({ error: "Send the launch transaction hash." }, 400);
  try {
    const r = await record(hash as Hex);
    if (r === "not-found") return json({ error: "That transaction is not on X Layer yet." }, 404);
    if (typeof r === "string") return json({ error: r }, 422);
    return json({ token: r });
  } catch (err) {
    console.error("registry record failed:", err instanceof Error ? err.message : err);
    return json({ error: "The launch could not be recorded. Try again." }, 502);
  }
}

export function OPTIONS(): Response {
  return new Response(null, {
    status: 204,
    headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type" },
  });
}
