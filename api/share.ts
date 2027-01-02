// Vercel Function: the share link for a token, served at /t/<address>.
// Link previews (X, Telegram, Discord) read the meta tags, which point at
// the generated card from /api/og; people are sent straight to the token
// page. The token page itself is a client-side app page, so it has no
// per-token meta tags of its own: this page is its preview.
// Self-contained: a Vercel Function cannot import other app files at runtime.
import { createPublicClient, http, isAddress, parseAbi, type Address } from "viem";

declare const process: { env: Record<string, string | undefined> };

const RPC = process.env.VITE_RPC_URL || "https://rpc.xlayer.tech";
const SITE = (process.env.VITE_SITE_URL || "https://www.trykips.app").replace(/\/$/, "");
const client = createPublicClient({ transport: http(RPC, { batch: true, retryCount: 2 }) });
const tokenAbi = parseAbi(["function name() view returns (string)", "function symbol() view returns (string)"]);

/** The description KIPS stored for a token it launched, if any. */
async function kipsDescription(token: string): Promise<string> {
  try {
    const res = await fetch(`${SITE}/api/registry`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return "";
    const { tokens } = (await res.json()) as { tokens?: { token: string; meta?: { description?: unknown } | null }[] };
    const d = tokens?.find((e) => e.token.toLowerCase() === token.toLowerCase())?.meta?.description;
    if (d === undefined && token.toLowerCase() === "0xc656869a3baa018887b41fdd1240f8eeebc9c2b2") return "Your agent works. Now let it earn. Describe it in one message. KIPS turns it into a token on X Layer in a single transaction, and a fee on every buy and sell pays the agent's own wallet. The more it trades, the more it earns.";
    return typeof d === "string" ? d : "";
  } catch {
    return "";
  }
}

/** Escapes text for HTML text and double-quoted attributes. */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const oneLine = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

export function sharePage(token: Address, name: string, symbol: string, about: string): string {
  const page = `${SITE}/agent/${token}`;
  const image = `${SITE}/api/og?token=${token}`;
  const title = `${oneLine(name, 60)} ($${oneLine(symbol, 16)}) on KIPS`;
  const description = oneLine(about, 200) || `Trade $${oneLine(symbol, 16)} on X Layer with KIPS.`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="KIPS">
<meta property="og:url" content="${esc(`${SITE}/t/${token}`)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@trykips">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(image)}">
<meta http-equiv="refresh" content="0; url=${esc(page)}">
<link rel="canonical" href="${esc(page)}">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#070809;color:#e9ecef;font:16px ui-monospace,monospace}a{color:#7b8cff}</style>
</head>
<body>
<p>Opening <a href="${esc(page)}">${esc(title)}</a>…</p>
<script>location.replace(${JSON.stringify(page).replace(/</g, "\\u003c")})</script>
</body>
</html>`;
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const raw = url.searchParams.get("token") ?? url.pathname.split("/").pop() ?? "";
  if (!isAddress(raw)) return Response.redirect(`${SITE}/explore`, 302);
  let name = "", symbol = "", about = "";
  try {
    const t = { address: raw, abi: tokenAbi } as const;
    const [n, s, description] = await Promise.all([
      client.readContract({ ...t, functionName: "name" }),
      client.readContract({ ...t, functionName: "symbol" }),
      kipsDescription(raw),
    ]);
    [name, symbol, about] = [n, s, description];
  } catch {
    // Not a token (or the chain is unreachable): still send people to the page.
    return Response.redirect(`${SITE}/agent/${raw}`, 302);
  }
  return new Response(sharePage(raw, name, symbol, about), {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300, s-maxage=600" },
  });
}
