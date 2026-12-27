import type { Address } from "viem";

/**
 * The official $KIPS token on Base, featured at the top of Explore and in the
 * Terminal. KIPS moved to Base before relaunching $KIPS there, so this is
 * empty for now: put the Base contract address here once $KIPS is live.
 */
export const OFFICIAL_TOKEN = null as Address | null;

export const isOfficial = (token: string) => OFFICIAL_TOKEN !== null && token.toLowerCase() === OFFICIAL_TOKEN.toLowerCase();
