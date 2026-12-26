import { describe, expect, it } from "vitest";
import { decodeAbiParameters, parseEther } from "viem";
import { CLANKER } from "../src/lib/chain/chain";
import { parseTokenMeta, poolIdOf, poolKeyFor, priceFromSqrt } from "../src/lib/chain/read";
import { minWithSlippage } from "../src/lib/chain/quote";
import { encodeV4Swap } from "../src/lib/chain/write";

// A real Clanker v5 launch on Base (checked against the chain): its Launched
// event gave this pool id with tick spacing 200.
const TOKEN = "0x0fc67Ea8854b23c4D40854E1455eF8871aeeCccc";
const POOL_ID = "0x693c136bfe0663be18cf882daab305a2efe584258fe1bac2a9dc8a77ad9cbbd0";
const ETH = "0x0000000000000000000000000000000000000000";

describe("Clanker pools", () => {
  it("rebuilds the pool key from the token and its pool id", () => {
    const key = poolKeyFor(TOKEN, ETH, POOL_ID, [60, 200]);
    expect(key).toEqual({ currency0: ETH, currency1: TOKEN, fee: 0, tickSpacing: 200, hooks: CLANKER.hook });
    expect(poolIdOf(key!)).toBe(POOL_ID);
    expect(poolKeyFor(TOKEN, ETH, POOL_ID, [60, 10])).toBeNull();
  });
  it("prices the token in ETH from the sqrt price, either currency order", () => {
    // sqrtPriceX96 for 1 token = 0.000000002 ETH with ETH as currency0: price1/0 = 5e8 tokens per ETH.
    const sqrt = BigInt(Math.round(Math.sqrt(5e8) * 2 ** 48)) * 2n ** 48n;
    const p = priceFromSqrt(sqrt, false);
    expect(Number(p) / 1e18).toBeCloseTo(2e-9, 12);
    expect(Number(priceFromSqrt(sqrt, true)) / 1e18).toBeCloseTo(5e8, -2);
    expect(priceFromSqrt(0n, false)).toBe(0n);
  });
});

describe("token metadata", () => {
  it("reads Clanker's image, metadata and context", () => {
    const m = parseTokenMeta(
      TOKEN,
      "Atlas",
      "ATLAS",
      "https://img.example/a.png",
      JSON.stringify({
        description: 'Trades.\n\n[kips:1]{"c":"trading","s":["swaps"]}',
        socialMediaUrls: [
          { platform: "x", url: "https://x.com/atlas" },
          { platform: "Telegram", url: "https://t.me/atlas" },
          { platform: "unknown", url: "https://nope" },
        ],
      }),
      JSON.stringify({ interface: "KIPS" }),
    );
    expect(m.kips).toBe(true);
    expect(m.about).toBe("Trades.");
    expect(m.profile).toEqual({ category: "trading", skills: ["swaps"], endpoint: "" });
    expect(m.socials).toMatchObject({ twitter: "https://x.com/atlas", telegram: "https://t.me/atlas", website: "" });
    expect(m.logo).toBe("https://img.example/a.png");
  });
  it("gives KIPS launches a profile even without the trailer, and none to other tokens", () => {
    expect(parseTokenMeta(TOKEN, "A", "A", "", "", '{"interface":"KIPS"}').profile?.category).toBe("other");
    const other = parseTokenMeta(TOKEN, "A", "A", "", "not json", '{"interface":"clanker.world"}');
    expect(other.kips).toBe(false);
    expect(other.profile).toBeNull();
  });
});

describe("Universal Router swap encoding", () => {
  const key = { currency0: ETH, currency1: TOKEN, fee: 0, tickSpacing: 200, hooks: CLANKER.hook } as const;
  it("encodes V4_SWAP with swap, settle-all and take-all", () => {
    const { commands, inputs } = encodeV4Swap(key, true, parseEther("0.01"), 123n);
    expect(commands).toBe("0x10");
    const [actions, params] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], inputs[0]);
    expect(actions).toBe("0x060c0f");
    const [settleCurrency, settleAmount] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], params[1]);
    const [takeCurrency, takeMin] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], params[2]);
    expect([settleCurrency, settleAmount]).toEqual([ETH, parseEther("0.01")]);
    expect([takeCurrency.toLowerCase(), takeMin]).toEqual([TOKEN.toLowerCase(), 123n]);
  });
  it("pays with the token and takes ETH on a sell", () => {
    const { inputs } = encodeV4Swap(key, false, 5n, 1n);
    const [, params] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], inputs[0]);
    const [settleCurrency] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], params[1]);
    const [takeCurrency] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], params[2]);
    expect(settleCurrency.toLowerCase()).toBe(TOKEN.toLowerCase());
    expect(takeCurrency).toBe(ETH);
  });
  it("applies slippage", () => {
    expect(minWithSlippage(10_000n, 300n)).toBe(9_700n);
  });
});
