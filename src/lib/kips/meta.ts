// A KIPS token's metadata lives in a small JSON file that KIPS stores and
// serves (www.trykips.app/api/meta/<id>); its URL is the metadataURI written
// on-chain by Xeno's launch. The fields Xeno and other X Layer apps read come
// first; the agent profile sits under "kips".
import { CATEGORIES, normalizeSkills, type AgentProfile, type Category, type LaunchForm } from "./agent";

export const LAUNCHPAD_NAME = "KIPS";

export interface KipsMetadata {
  name: string;
  symbol: string;
  description: string;
  image: string;
  website: string;
  x: string;
  telegram: string;
  discord: string;
  links: { website: string; twitter: string; telegram: string; discord: string };
  launchpad: string;
  launchpadUrl: string;
  kips: { v: 1; category: Category; skills: string[]; endpoint: string };
}

export function buildMetadata(form: LaunchForm, site: string): KipsMetadata {
  const s = form.socials;
  const t = (v: string) => v.trim();
  return {
    name: t(form.name),
    symbol: t(form.symbol),
    description: t(form.about),
    image: t(form.logo),
    website: t(s.website),
    x: t(s.twitter),
    telegram: t(s.telegram),
    discord: t(s.discord),
    links: { website: t(s.website), twitter: t(s.twitter), telegram: t(s.telegram), discord: t(s.discord) },
    launchpad: LAUNCHPAD_NAME,
    launchpadUrl: site,
    kips: {
      v: 1,
      category: form.profile.category,
      skills: normalizeSkills(form.profile.skills),
      endpoint: t(form.profile.endpoint),
    },
  };
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** The agent profile from a metadata file, or null when it was not made by KIPS. */
export function profileFromMetadata(raw: Record<string, unknown>): AgentProfile | null {
  const k = raw.kips;
  if (!k || typeof k !== "object") return null;
  const o = k as Record<string, unknown>;
  const category = CATEGORIES.includes(o.category as Category) ? (o.category as Category) : "other";
  const skills = Array.isArray(o.skills) ? normalizeSkills(o.skills.filter((x): x is string => typeof x === "string")) : [];
  return { category, skills, endpoint: str(o.endpoint) };
}

export interface ParsedMetadata {
  name: string;
  symbol: string;
  about: string;
  logo: string;
  profile: AgentProfile | null;
  socials: { twitter: string; telegram: string; discord: string; website: string; farcaster: string };
}

/** Reads any launchpad-style metadata JSON (KIPS, Xeno and similar). */
export function parseMetadata(raw: unknown): ParsedMetadata {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const links = o.links && typeof o.links === "object" ? (o.links as Record<string, unknown>) : {};
  return {
    name: str(o.name),
    symbol: str(o.symbol),
    about: str(o.description),
    logo: str(o.image),
    profile: profileFromMetadata(o),
    socials: {
      twitter: str(o.x) || str(o.twitter) || str(links.twitter),
      telegram: str(o.telegram) || str(links.telegram),
      discord: str(o.discord) || str(links.discord),
      website: str(o.website) || str(links.website),
      farcaster: "",
    },
  };
}
