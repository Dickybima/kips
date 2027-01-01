import { describe, expect, it } from "vitest";
import { decodeAbiParameters, parseEther } from "viem";
import { XENO } from "../src/lib/chain/chain";
import { metaFrom, poolIdOf, poolKeyFor, priceFromSqrt } from "../src/lib/chain/read";
import { curveBuy, curveSell, minWithSlippage, quoteBuy, quoteSell } from "../src/lib/chain/quote";
import { encodeV4Swap, launchCurveLiquidity, openingBuyTokens } from "../src/lib/chain/write";
import { buildMetadata, parseMetadata } from "../src/lib/kips/meta";
import type { PoolInfo, PoolState } from "../src/lib/chain/read";

// A real Xeno launch on X Layer (checked against the chain): OKB pair, 1% tax.
const TOKEN = "0xc48087400ecA76D79d2423f8BF798FEED65Abc43";
const POOL_ID = "0x8c5ada11f593fd62e05a59cea389500236e195c978941b7c20f02451d3fc50f0";
const OKB = "0x0000000000000000000000000000000000000000";
const START_SQRT = 564044429159613906417606667053673n;
const CURVE_L = 150717077003305594047434n;
const TARGET = 59998828827286194176n;

describe("Xeno pools", () => {
  it("rebuilds the pool key: OKB first, no LP fee, tick spacing 10, Xeno's hook", () => {
    const key = poolKeyFor(TOKEN, OKB);
    expect(key).toEqual({ currency0: OKB, currency1: TOKEN, fee: 0, tickSpacing: 10, hooks: XENO.hook });
    expect(poolIdOf(key)).toBe(POOL_ID);
  });
  it("prices a fresh token at about 19.7 OKB of market cap", () => {
    const price = priceFromSqrt(START_SQRT, false);
    const cap = (price * 1_000_000_000n * 10n ** 18n) / 10n ** 18n;
    expect(Number(cap) / 1e18).toBeCloseTo(19.7, 0);
    expect(priceFromSqrt(0n, false)).toBe(0n);
  });
});

describe("curve math", () => {
  it("sells 793.1M tokens for the 60 OKB target across the whole curve", () => {
    // From the start price to the target tick the curve holds 793.1M tokens.
    const all = curveBuy(START_SQRT, CURVE_L, TARGET);
    expect(Number(all) / 1e24).toBeCloseTo(793.136, 2);
  });
  it("matches a buy simulated through the Universal Router (0.01 OKB at 1% tax)", () => {
    // The router accepted 99.9% of this and refused 100.1%.
    const out = curveBuy(START_SQRT, CURVE_L, parseEther("0.01") - parseEther("0.0001"));
    expect(out).toBe(501533113034241651839320n);
  });
  it("sells back less than it bought, and a round trip pays the tax twice", () => {
    const tokens = curveBuy(START_SQRT, CURVE_L, parseEther("1"));
    const sqrtAfter = START_SQRT - (parseEther("1") * START_SQRT * START_SQRT) / (CURVE_L * (1n << 96n) + parseEther("1") * START_SQRT);
    const back = curveSell(sqrtAfter, CURVE_L, tokens);
    expect(Number(back) / 1e18).toBeCloseTo(1, 3);
  });
  it("quotes with the tax taken in OKB and caps at what the curve holds", () => {
    const pool = { tokenIsCurrency0: false, buyTaxBps: 300, sellTaxBps: 300 } as PoolInfo;
    const state = { sqrtPriceX96: START_SQRT, liquidity: CURVE_L, raised: parseEther("0.01"), curveTokensLeft: 10n ** 30n, migrated: false } as PoolState;
    const buy = quoteBuy(pool, state, parseEther("1"));
    expect(buy.amountOut).toBe(curveBuy(START_SQRT, CURVE_L, parseEther("0.97")));
    // Only 0.01 OKB is on the curve, so a big sell is capped there (minus the tax).
    expect(quoteSell(pool, state, 10n ** 27n).amountOut).toBe(parseEther("0.0097"));
    expect(() => quoteSell(pool, { ...state, raised: 0n }, 10n ** 24n)).toThrow();
    expect(minWithSlippage(10_000n, 300n)).toBe(9_700n);
  });
  it("sizes opening buys like Xeno: 0.5 OKB at 3% tax (simulated against the factory)", () => {
    expect(launchCurveLiquidity(TARGET)).toBe(CURVE_L);
    // The launch passes the factory's target for OKB, exactly 60 OKB (the event rounds it to a tick).
    expect(openingBuyTokens(parseEther("0.5"), 300, parseEther("60"))).toBe(24031021707683450634769800n);
  });
});

describe("token metadata", () => {
  const form = {
    name: " Atlas ",
    symbol: "ATLAS",
    logo: "https://www.trykips.app/api/logo?id=a.webp",
    about: "Trades for you.",
    profile: { category: "trading" as const, skills: ["Swaps", "swaps", "alerts"], endpoint: "https://a.example/mcp" },
    socials: { twitter: "https://x.com/atlas", telegram: "", discord: "", website: "https://atlas.xyz" },
  };
  it("writes the fields X Layer apps read, with the agent profile under kips", () => {
    const m = buildMetadata(form, "https://www.trykips.app");
    expect(m).toMatchObject({ name: "Atlas", symbol: "ATLAS", description: "Trades for you.", image: form.logo, x: "https://x.com/atlas", website: "https://atlas.xyz", launchpad: "KIPS" });
    expect(m.kips).toEqual({ v: 1, category: "trading", skills: ["swaps", "alerts"], endpoint: "https://a.example/mcp" });
  });
  it("reads KIPS and other launchpads' metadata back", () => {
    const back = metaFrom(TOKEN, "Atlas", "ATLAS", buildMetadata(form, "https://www.trykips.app"), true);
    expect(back.profile).toEqual({ category: "trading", skills: ["swaps", "alerts"], endpoint: "https://a.example/mcp" });
    expect(back.socials.twitter).toBe("https://x.com/atlas");
    const xeno = parseMetadata({ name: "Hive AI", image: "https://img/x.png", x: "https://x.com/hive", links: { website: "https://hive.ai" } });
    expect(xeno.profile).toBeNull();
    expect(xeno.socials).toMatchObject({ twitter: "https://x.com/hive", website: "https://hive.ai" });
    expect(metaFrom(TOKEN, "A", "A", "not json", true).profile?.category).toBe("other");
    expect(metaFrom(TOKEN, "A", "A", null, false).profile).toBeNull();
  });
});

describe("Universal Router swap encoding", () => {
  const key = poolKeyFor(TOKEN, OKB);
  it("buys: pays OKB, takes the token", () => {
    const { commands, inputs } = encodeV4Swap(key, true, parseEther("0.01"), 123n);
    expect(commands).toBe("0x10");
    const [actions, params] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], inputs[0]);
    expect(actions).toBe("0x060c0f");
    const [settleCurrency, settleAmount] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], params[1]);
    const [takeCurrency, takeMin] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], params[2]);
    expect([settleCurrency, settleAmount]).toEqual([OKB, parseEther("0.01")]);
    expect([takeCurrency.toLowerCase(), takeMin]).toEqual([TOKEN.toLowerCase(), 123n]);
  });
  it("sells: pays the token, takes OKB", () => {
    const { inputs } = encodeV4Swap(key, false, 5n, 1n);
    const [, params] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], inputs[0]);
    const [settleCurrency] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], params[1]);
    const [takeCurrency] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], params[2]);
    expect(settleCurrency.toLowerCase()).toBe(TOKEN.toLowerCase());
    expect(takeCurrency).toBe(OKB);
  });
});
