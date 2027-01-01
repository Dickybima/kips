// The question script behind the KIPS terminal. Pure data and functions so the
// conversation can be tested without a browser.
import { isAddress } from "viem";
import { AGENT_CATEGORIES, LIMITS, byteLength, safeUrl, type Category, type LaunchForm } from "./agent";
import { parseAmount } from "../format";

export interface Answers {
  name: string;
  symbol: string;
  about: string;
  category: string;
  skills: string;
  endpoint: string;
  logo: string;
  website: string;
  twitter: string;
  telegram: string;
  wallet: string;
  tax: string;
  /** Anti-sniper period in seconds: 0, 30, 60 or 120. */
  guard: string;
  buy: string;
}

export interface WizardContext {
  /** Bounds on the trading tax, in basis points; null while unknown. */
  minTaxBps?: number | null;
  maxTaxBps: number | null;
}

export interface Step {
  key: keyof Answers;
  ask: (ctx: WizardContext) => string;
  /** Used when the user presses enter or types "skip". Without one the step is required. */
  fallback?: string;
  /** Normalises the answer; throws an Error with a user-facing message when invalid. */
  parse: (raw: string, ctx: WizardContext) => string;
}

const fail = (msg: string): never => {
  throw new Error(msg);
};

const text = (label: string, max: number) => (raw: string) =>
  byteLength(raw) > max ? fail(`${label} is too long (max ${max} bytes).`) : raw;

const url = (label: string) => (raw: string) => (safeUrl(raw) ? raw : fail(`${label} must be an http(s) URL.`));

export const STEPS: Step[] = [
  { key: "name", ask: () => "What is your agent called?", parse: text("Name", LIMITS.name) },
  {
    key: "symbol",
    ask: () => "Ticker?",
    parse: (raw) =>
      /\s/.test(raw) ? fail("A ticker cannot contain spaces.") : text("Ticker", LIMITS.symbol)(raw.replace(/^\$/, "").toUpperCase()),
  },
  {
    key: "about",
    ask: () => "What does it do? Describe it in one message, or type skip.",
    fallback: "",
    parse: (raw) => raw,
  },
  {
    key: "category",
    ask: () => `Category? ${AGENT_CATEGORIES.join(" / ")} (or skip for other)`,
    fallback: "other",
    parse: (raw) =>
      AGENT_CATEGORIES.includes(raw.toLowerCase() as Category) ? raw.toLowerCase() : fail(`Pick one of: ${AGENT_CATEGORIES.join(", ")}.`),
  },
  { key: "skills", ask: () => "Skills, comma separated? (enter to skip)", fallback: "", parse: (raw) => raw },
  {
    key: "endpoint",
    ask: () => "Agent endpoint — an API, MCP or A2A URL? (enter to skip)",
    fallback: "",
    parse: url("Endpoint"),
  },
  {
    key: "logo",
    ask: () => "Logo URL, https:// or ipfs://? (enter to skip)",
    fallback: "",
    parse: (raw) => (safeUrl(raw) ? text("Logo URL", LIMITS.logo)(raw) : fail("Logo must be an http(s) or ipfs:// URL.")),
  },
  { key: "website", ask: () => "Website? (enter to skip)", fallback: "", parse: text("Website", LIMITS.social) },
  { key: "twitter", ask: () => "X / Twitter link? (enter to skip)", fallback: "", parse: text("X link", LIMITS.social) },
  { key: "telegram", ask: () => "Telegram link? (enter to skip)", fallback: "", parse: text("Telegram link", LIMITS.social) },
  {
    key: "wallet",
    ask: () => "Agent wallet that earns the creator fee? (enter to use your own wallet)",
    fallback: "",
    parse: (raw) => (isAddress(raw) ? raw : fail("That is not a valid address.")),
  },
  {
    key: "tax",
    ask: () => `Total tax on every buy and sell: ${TAX_CHOICES.join(", ")}%? (enter for 3, the creator earns 2% of each trade)`,
    fallback: "3",
    parse: (raw) => {
      const v = raw.toLowerCase().replace(/%$/, "").trim();
      if (v === "no" || v === "none" || v === "no tax" || v === "0") return "0.3";
      const n = Number(v);
      if (!TAX_CHOICES.includes(n)) fail(`Xeno offers a total tax of ${TAX_CHOICES.join(", ")}% (0.3% is "No tax": no creator fee).`);
      return String(n);
    },
  },
  {
    key: "guard",
    ask: () => "Anti-sniper period, limiting buys right after launch: 0, 30, 60 or 120 seconds? (enter for none)",
    fallback: "0",
    parse: (raw) => {
      const v = raw.toLowerCase().replace(/\s*(s|sec|secs|seconds)$/, "").trim();
      if (v === "no" || v === "none" || v === "off") return "0";
      if (v === "1m" || v === "1 min") return "60";
      if (v === "2m" || v === "2 min") return "120";
      const n = Number(v);
      if (![0, 30, 60, 120].includes(n)) fail("Pick 0, 30, 60 or 120 seconds.");
      return String(n);
    },
  },
  {
    key: "buy",
    ask: () => "Opening buy in OKB, made in the launch transaction (up to 5% of the supply, about 1 OKB)? (enter for none)",
    fallback: "",
    parse: (raw) => (parseAmount(raw.replace(/\s*okb$/i, "")) !== null ? raw.replace(/\s*okb$/i, "") : fail("Enter an OKB amount, for example 0.1.")),
  },
];

export type StepResult = { ok: true; value: string } | { ok: false; error: string };

export function answerStep(step: Step, raw: string, ctx: WizardContext): StepResult {
  const input = raw.trim();
  if (input === "" || input.toLowerCase() === "skip") {
    return step.fallback !== undefined ? { ok: true, value: step.fallback } : { ok: false, error: "This one is required." };
  }
  try {
    return { ok: true, value: step.parse(input, ctx) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export function toLaunchForm(a: Answers): LaunchForm {
  return {
    name: a.name,
    symbol: a.symbol,
    logo: a.logo,
    about: a.about,
    profile: { category: a.category as Category, skills: a.skills.split(","), endpoint: a.endpoint },
    socials: { twitter: a.twitter, telegram: a.telegram, discord: "", website: a.website },
  };
}

/** The total taxes Xeno offers, in %. 0.3% is its "No tax": no creator fee, all to Xeno. */
export const TAX_CHOICES = [0.3, 1, 1.5, 2, 2.5, 3];

export const taxBps = (a: Answers) => Math.round(Number(a.tax) * 100);
export const guardSeconds = (a: Answers) => Number(a.guard || 0);
export const initialBuyWei = (a: Answers) => (a.buy ? (parseAmount(a.buy) ?? 0n) : 0n);
