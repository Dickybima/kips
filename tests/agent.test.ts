import { describe, expect, it } from "vitest";
import {
  KIPS_TAG,
  LIMITS,
  decodeDescription,
  encodeDescription,
  normalizeSkills,
  safeUrl,
  validateLaunchForm,
  type LaunchForm,
} from "../src/lib/kips/agent";

const profile = { category: "trading" as const, skills: ["Swaps", " alerts ", "swaps"], endpoint: "https://a.example/mcp" };

describe("agent description trailer", () => {
  it("round-trips the profile and keeps the human text clean", () => {
    const d = encodeDescription("Trades for you.\nSecond line.", profile);
    expect(d.startsWith("Trades for you.\nSecond line.\n\n" + KIPS_TAG)).toBe(true);
    expect(decodeDescription(d)).toEqual({
      about: "Trades for you.\nSecond line.",
      profile: { category: "trading", skills: ["swaps", "alerts"], endpoint: "https://a.example/mcp" },
    });
  });
  it("treats plain Pons tokens and malformed trailers as non-agents", () => {
    expect(decodeDescription("just a memecoin")).toEqual({ about: "just a memecoin", profile: null });
    expect(decodeDescription(`x ${KIPS_TAG}{not json`).profile).toBeNull();
    expect(decodeDescription(`x ${KIPS_TAG}"str"`).profile).toBeNull();
  });
  it("sanitises untrusted on-chain profile fields", () => {
    const d = decodeDescription(`${KIPS_TAG}{"c":"evil","s":["ok",5,"${"x".repeat(60)}"],"e":7}`);
    expect(d.profile).toEqual({ category: "other", skills: ["ok", "x".repeat(32)], endpoint: "" });
  });
  it("caps skills at eight", () => {
    expect(normalizeSkills("a,b,c,d,e,f,g,h,i,j")).toHaveLength(8);
  });
});

describe("safeUrl", () => {
  it("allows only http(s) and ipfs", () => {
    expect(safeUrl("https://x.example/a.png")).toBe("https://x.example/a.png");
    expect(safeUrl("ipfs://bafy123")).toBe("https://ipfs.io/ipfs/bafy123");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("data:text/html,x")).toBeNull();
    expect(safeUrl("")).toBeNull();
  });
});

describe("validateLaunchForm", () => {
  const ok: LaunchForm = {
    name: "Atlas",
    symbol: "ATLAS",
    logo: "",
    about: "An agent.",
    profile,
    socials: { twitter: "", telegram: "", discord: "", website: "" },
  };
  it("accepts a minimal form", () => expect(validateLaunchForm(ok)).toEqual([]));
  it("enforces the metadata byte limits, counting the profile trailer", () => {
    expect(validateLaunchForm({ ...ok, name: "", symbol: "" })).toHaveLength(2);
    expect(validateLaunchForm({ ...ok, symbol: "é".repeat(9) })).toHaveLength(1);
    expect(validateLaunchForm({ ...ok, about: "a".repeat(LIMITS.description) })).toHaveLength(1);
    expect(validateLaunchForm({ ...ok, logo: "ftp://x" })).toHaveLength(1);
  });
});
