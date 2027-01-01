// Vercel Function: stores and serves KIPS token metadata.
//
//   POST /api/meta        { name, symbol, description, image, ... } -> { metadataURI }
//   GET  /api/meta/<id>   the JSON file (vercel.json rewrites it to ?id=<id>)
//
// The metadataURI is what Xeno's launch writes on-chain for the token, so X
// Layer apps (Xeno, explorers, wallets) read the token's picture and links here.
import { get, put } from "@vercel/blob";

declare const process: { env: Record<string, string | undefined> };

const SITE = (process.env.VITE_SITE_URL || "https://www.trykips.app").replace(/\/$/, "");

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

export const META_ID = /^[A-Za-z0-9]{16}$/;

const LIMITS: Record<string, number> = {
  name: 64,
  symbol: 16,
  description: 2048,
  image: 512,
  website: 256,
  x: 256,
  telegram: 256,
  discord: 256,
};
const CATEGORIES = ["assistant", "trading", "research", "social", "gaming", "infra", "other", "profile"];

const json = (body: unknown, status = 200, cache = "no-store") =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": cache, "access-control-allow-origin": "*" },
  });

const isUrl = (s: string) => {
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
};

/** Cleans a metadata request into the file that is stored. Returns an error message instead when it is not valid. */
export function cleanMetadata(raw: unknown, site = SITE): Record<string, unknown> | string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "Send the token details as JSON.";
  const o = raw as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const [key, max] of Object.entries(LIMITS)) {
    const v = o[key];
    if (v !== undefined && typeof v !== "string") return `${key} must be text.`;
    const s = (v ?? "").trim();
    if (new TextEncoder().encode(s).length > max) return `${key} is too long.`;
    if (s && key !== "name" && key !== "symbol" && key !== "description" && !isUrl(s)) return `${key} must be a link.`;
    out[key] = s;
  }
  if (!out.name) return "The name is missing.";
  if (!out.symbol) return "The ticker is missing.";
  const k = o.kips && typeof o.kips === "object" ? (o.kips as Record<string, unknown>) : {};
  const skills = Array.isArray(k.skills) ? k.skills.filter((x): x is string => typeof x === "string").map((x) => x.trim().toLowerCase().slice(0, 32)).filter(Boolean).slice(0, 8) : [];
  const endpoint = typeof k.endpoint === "string" && isUrl(k.endpoint.trim()) ? k.endpoint.trim().slice(0, 256) : "";
  return {
    ...out,
    links: { website: out.website, twitter: out.x, telegram: out.telegram, discord: out.discord },
    twitter: out.x,
    external_link: out.website,
    launchpad: "KIPS",
    launchpadUrl: site,
    kips: { v: 1, category: CATEGORIES.includes(k.category as string) ? k.category : "other", skills, endpoint },
  };
}

const newId = () => {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => abc[b % abc.length]).join("");
};

export async function POST(request: Request): Promise<Response> {
  if (Number(request.headers.get("content-length") ?? 0) > 16_000) return json({ error: "The token details are too long." }, 413);
  const body = await request.json().catch(() => null);
  const meta = cleanMetadata(body);
  if (typeof meta === "string") return json({ error: meta }, 400);
  const id = newId();
  const file = JSON.stringify(meta);
  const options = { contentType: "application/json", addRandomSuffix: false, cacheControlMaxAge: 31_536_000, ...blobAuth() };
  try {
    try {
      await put(`meta/${id}.json`, file, { ...options, access: "public" });
    } catch (err) {
      if (!(err instanceof Error) || !isPrivateStoreError(err.message)) throw err;
      await put(`meta/${id}.json`, file, { ...options, access: "private" });
    }
    return json({ metadataURI: `${SITE}/api/meta/${id}` });
  } catch (err) {
    console.error("metadata store failed:", err instanceof Error ? err.message : err);
    return json({ error: "The token details could not be saved. Try again." }, 502);
  }
}

/** Reads a stored file from the Blob store, private or public. */
export async function readBlobText(pathname: string): Promise<string | null> {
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

export async function GET(request: Request): Promise<Response> {
  const id = (new URL(request.url).searchParams.get("id") ?? "").replace(/\.json$/, "");
  if (!META_ID.test(id)) return json({ error: "Unknown token." }, 404);
  const text = await readBlobText(`meta/${id}.json`);
  if (!text) return json({ error: "Unknown token." }, 404);
  return new Response(text, {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=31536000, immutable",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
    },
  });
}

export function OPTIONS(): Response {
  return new Response(null, {
    status: 204,
    headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type" },
  });
}
