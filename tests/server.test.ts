import { describe, expect, it } from "vitest";
import { cleanMetadata } from "../api/meta";
import { kipsMetaId } from "../api/registry";

describe("metadata files", () => {
  it("keeps the known fields, links them the way X Layer apps read them, and marks KIPS", () => {
    const m = cleanMetadata({ name: " Atlas ", symbol: "ATLAS", description: "Trades.", image: "https://i/a.png", x: "https://x.com/a", kips: { category: "trading", skills: ["Swaps", 5], endpoint: "javascript:alert(1)" }, extra: "dropped" }, "https://www.trykips.app");
    expect(m).toMatchObject({ name: "Atlas", symbol: "ATLAS", image: "https://i/a.png", links: { twitter: "https://x.com/a" }, launchpad: "KIPS" });
    expect((m as { kips: unknown }).kips).toEqual({ v: 1, category: "trading", skills: ["swaps"], endpoint: "" });
    expect(m).not.toHaveProperty("extra");
  });
  it("refuses missing, oversized or non-link fields", () => {
    expect(cleanMetadata({ symbol: "A" })).toBe("The name is missing.");
    expect(cleanMetadata({ name: "A", symbol: "A", image: "javascript:alert(1)" })).toBe("image must be a link.");
    expect(cleanMetadata({ name: "A".repeat(65), symbol: "A" })).toBe("name is too long.");
    expect(cleanMetadata("nope")).toBe("Send the token details as JSON.");
  });
});

describe("registry", () => {
  it("only accepts launches whose metadata KIPS hosts", () => {
    expect(kipsMetaId("https://www.trykips.app/api/meta/AbCdEfGhIjKlMnOp", "https://www.trykips.app")).toBe("AbCdEfGhIjKlMnOp");
    expect(kipsMetaId("https://trykips.app/api/meta/AbCdEfGhIjKlMnOp", "https://www.trykips.app")).toBe("AbCdEfGhIjKlMnOp");
    expect(kipsMetaId("https://xeno.cash/api/meta/AbCdEfGhIjKlMnOp", "https://www.trykips.app")).toBeNull();
    expect(kipsMetaId("https://www.trykips.app/api/meta/../../x", "https://www.trykips.app")).toBeNull();
  });
});
