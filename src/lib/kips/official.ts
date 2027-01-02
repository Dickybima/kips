import type { Address } from "viem";

/**
 * The official $KIPS token on X Layer (launched on Xeno, paired with OKB),
 * featured at the top of Explore and in the Terminal.
 */
export const OFFICIAL_TOKEN = "0xDaD294eEC4A853B4a9C6c0FA2912443fbCAb61F3" as Address | null;

/**
 * Its picture and description, as published with its launch on Xeno. It was
 * not launched through the KIPS form, so the KIPS list of launches does not hold them.
 */
export const OFFICIAL_META = {
  image: "https://i7leazkgysxe8kln.public.blob.vercel-storage.com/launch/w6ZRNUWv30jhMYov.png",
  description: "Your agent works. Now let it earn. Describe it in one message. KIPS turns it into a token on X Layer in a single transaction, and a fee on every buy and sell pays the agent's own wallet. The more it trades, the more it earns.",
  x: "https://x.com/trykips",
  website: "https://www.trykips.app",
};

export const isOfficial = (token: string) => OFFICIAL_TOKEN !== null && token.toLowerCase() === OFFICIAL_TOKEN.toLowerCase();
