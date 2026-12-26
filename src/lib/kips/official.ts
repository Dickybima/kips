import type { Address } from "viem";

/**
 * The official $KIPS token on Base (a Clanker v5 token), featured at the top of
 * Explore, first in the Terminal, and marked OFFICIAL on share cards and in MCP.
 */
export const OFFICIAL_TOKEN = "0x03fDE0DCDE658Fb1b2862aE4f8f521140208cccc" as Address | null;

export const isOfficial = (token: string) => OFFICIAL_TOKEN !== null && token.toLowerCase() === OFFICIAL_TOKEN.toLowerCase();
