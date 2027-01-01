import type { Address } from "viem";

/**
 * The official $KIPS token on X Layer, featured at the top of Explore and in
 * the Terminal. Empty for now: put its X Layer contract address here once it is live.
 */
export const OFFICIAL_TOKEN = null as Address | null;

export const isOfficial = (token: string) => OFFICIAL_TOKEN !== null && token.toLowerCase() === OFFICIAL_TOKEN.toLowerCase();
