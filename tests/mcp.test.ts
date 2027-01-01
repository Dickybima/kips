import { describe, expect, it } from "vitest";
import { POST, GET, TOOLS, appLink, curveBuy as mcpBuy, curveSell as mcpSell, handle, parseHandle, poolKeyFor as mcpPoolKey, priceFromSqrt as mcpPrice } from "../api/mcp";
import { poolKeyFor, priceFromSqrt } from "../src/lib/chain/read";
import { curveBuy, curveSell } from "../src/lib/chain/quote";
import { launchPrefill, routeParams } from "../src/lib/kips/prefill";
import { parseTrade } from "../src/lib/kips/trade-intent";

const rpc = (body: unknown) => POST(new Request("https://www.trykips.app/api/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));

describe("MCP protocol", () => {
  it("initializes with a supported protocol version", async () => {
    const res = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {} } });
    const { result } = await res.json();
    expect(result.protocolVersion).toBe("2025-03-26");
    expect(result.capabilities.tools).toBeDefined();
    expect(result.serverInfo.name).toBe("kips");
    const fallback = await (await rpc({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } })).json();
    expect(fallback.result.protocolVersion).toBe("2025-06-18");
  });
  it("accepts notifications with 202 and no body", async () => {
    const res = await rpc({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(res.status).toBe(202);
  });
  it("lists every tool with a JSON schema", async () => {
    const { result } = await (await rpc({ jsonrpc: "2.0", id: 3, method: "tools/list" })).json();
    expect(result.tools.map((t: { name: string }) => t.name)).toEqual(TOOLS.map((t) => t.name));
    for (const t of result.tools) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.run).toBeUndefined();
    }
  });
  it("answers errors the JSON-RPC way", async () => {
    expect((await handle({ jsonrpc: "2.0", id: 4, method: "nope" }))?.error).toMatchObject({ code: -32601 });
    expect((await handle({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "nope" } }))?.error).toMatchObject({ code: -32602 });
    const bad = await POST(new Request("https://x/api/mcp", { method: "POST", body: "{not json" }));
    expect(bad.status).toBe(400);
    expect(GET().status).toBe(405);
  });
  it("reports bad tool input as a tool error, not a crash", async () => {
    const r = await handle({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "prepare_launch", arguments: { name: "Atlas", ticker: "AT LAS" } } });
    expect(r?.result).toMatchObject({ isError: true });
  });
});

describe("prepare tools", () => {
  it("builds a launch link the launch form reads back", async () => {
    const r = await handle({
      jsonrpc: "2.0", id: 7, method: "tools/call",
      params: { name: "prepare_launch", arguments: { name: "Atlas & Co", ticker: "$atlas", description: "Trades momentum", x: "@atlas", opening_buy_okb: "0.1", tax_pct: 2, anti_sniper_seconds: 60 } },
    });
    const link = (r?.result as { structuredContent: { link: string } }).structuredContent.link;
    expect(link.startsWith("https://www.trykips.app/launch?")).toBe(true);
    expect(launchPrefill(routeParams(link))).toEqual({
      name: "Atlas & Co", symbol: "ATLAS", about: "Trades momentum", twitter: "https://x.com/atlas", buy: "0.1", tax: "2", guard: "60",
    });
  });
  it("writes trade commands the Terminal understands", () => {
    const T = "0xd1F91331F3c9CE8b4C4E265392c27Afb90a7f82C";
    expect(parseTrade(`swap 0.01 okb to ${T}`)).toMatchObject({ kind: "buy", eth: "0.01" });
    expect(parseTrade(`swap 0.01 eth to ${T}`)).toMatchObject({ kind: "buy", eth: "0.01" });
    expect(parseTrade(`sell 50% ${T}`)).toMatchObject({ kind: "sell", amount: { kind: "pct", pct: 50 } });
    expect(parseTrade(`sell all ${T}`)).toMatchObject({ kind: "sell", amount: { kind: "all" } });
    expect(parseTrade(`sell 1000000 ${T}`)).toMatchObject({ kind: "sell", amount: { kind: "tokens", amount: "1000000" } });
    const link = appLink("terminal", { cmd: `sell 50% ${T}` });
    expect(routeParams(link).get("cmd")).toBe(`sell 50% ${T}`);
  });
  it("reads X handles like the site does", () => {
    expect(parseHandle("https://x.com/jack?s=1")).toBe("jack");
    expect(parseHandle("@Robinhood_App")).toBe("Robinhood_App");
    expect(parseHandle("not valid!")).toBeNull();
  });
});

describe("chain logic matches the site", () => {
  const TOKEN = "0xc48087400ecA76D79d2423f8BF798FEED65Abc43";
  const OKB = "0x0000000000000000000000000000000000000000";
  it("rebuilds the same pool key", () => {
    expect(mcpPoolKey(TOKEN, OKB)).toEqual(poolKeyFor(TOKEN, OKB));
  });
  it("quotes the curve the same way", () => {
    const sqrt = 564044429159613906417606667053673n, L = 150717077003305594047434n;
    for (const x of [10n ** 15n, 10n ** 18n, 7n * 10n ** 19n]) {
      expect(mcpBuy(sqrt, L, x)).toBe(curveBuy(sqrt, L, x));
      expect(mcpSell(sqrt, L, x * 10n ** 6n)).toBe(curveSell(sqrt, L, x * 10n ** 6n));
    }
  });
  it("prices tokens the same way", () => {
    for (const sqrt of [1n << 96n, 79228162514264337593543950336n * 3n, 1771845812700903892492222464n]) {
      expect(mcpPrice(sqrt, false)).toBe(priceFromSqrt(sqrt, false));
      expect(mcpPrice(sqrt, true)).toBe(priceFromSqrt(sqrt, true));
    }
  });
  it("rejects a tax Xeno does not offer", async () => {
    const r = await handle({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "prepare_launch", arguments: { name: "A", ticker: "A", tax_pct: 15 } } });
    expect(r?.result).toMatchObject({ isError: true });
  });
});
