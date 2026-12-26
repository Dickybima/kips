import { describe, expect, it } from "vitest";
import { isAppLink, upgradeHashUrl } from "../src/lib/router";
import { parseRoute } from "../src/App";

const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };
const link = (href: string, attrs: Record<string, string> = {}) =>
  ({ getAttribute: (k: string) => (k === "href" ? href : attrs[k] ?? null), hasAttribute: (k: string) => k in attrs, target: attrs.target ?? "" }) as unknown as HTMLAnchorElement;

describe("clean URLs", () => {
  it("reads pages from clean paths", () => {
    expect(parseRoute("/")).toEqual({ page: "home" });
    expect(parseRoute("/explore")).toEqual({ page: "explore" });
    expect(parseRoute("/launch")).toEqual({ page: "launch" });
    expect(parseRoute("/agent")).toEqual({ page: "launch" });
    expect(parseRoute("/launch?name=Atlas&ticker=ATLAS")).toEqual({ page: "launch" });
    expect(parseRoute("/kips")).toEqual({ page: "launch" });
    expect(parseRoute("/agent/0x0fc67Ea8854b23c4D40854E1455eF8871aeeCccc")).toEqual({
      page: "token",
      token: "0x0fc67Ea8854b23c4D40854E1455eF8871aeeCccc",
    });
    expect(parseRoute("/nope")).toEqual({ page: "home" });
  });
  it("turns old #/ links into clean paths", () => {
    const seen: string[] = [];
    upgradeHashUrl({ hash: "#/agent/0xabc", pathname: "/" }, (u) => seen.push(u));
    upgradeHashUrl({ hash: "#/tokenize?u=jack", pathname: "/" }, (u) => seen.push(u));
    upgradeHashUrl({ hash: "#section", pathname: "/" }, (u) => seen.push(u));
    upgradeHashUrl({ hash: "#/explore", pathname: "/mcp" }, (u) => seen.push(u));
    expect(seen).toEqual(["/agent/0xabc", "/tokenize?u=jack"]);
  });
  it("handles in-app links and leaves the rest to the browser", () => {
    expect(isAppLink(link("/explore"), click)).toBe(true);
    expect(isAppLink(link("/agent?name=Atlas"), click)).toBe(true);
    expect(isAppLink(link("/t/0xabc"), click)).toBe(false);
    expect(isAppLink(link("/api/mcp"), click)).toBe(false);
    expect(isAppLink(link("/logo.png"), click)).toBe(false);
    expect(isAppLink(link("https://x.com/trykips"), click)).toBe(false);
    expect(isAppLink(link("//evil.example/x"), click)).toBe(false);
    expect(isAppLink(link("/explore", { target: "_blank" }), click)).toBe(false);
    expect(isAppLink(link("/explore"), { ...click, metaKey: true })).toBe(false);
  });
});
