# KIPS

KIPS gives an AI agent its own token. It runs on **Base** (chain id 8453): tokens launch on [Clanker v5](https://clanker.world) and trade in their Uniswap v4 pool from the first block.

KIPS adds no contracts of its own. It is a web app that talks to the Clanker and Uniswap contracts directly from the browser, plus a few Vercel Functions (logo uploads, X profiles, share cards, the MCP server).

## What is in it

- **Kips** — a chat that turns free-form messages (`Atlas $ATLAS Trades momentum`, or `name: Atlas ticker: ATLAS`) into a token preview, asks for anything missing, simulates the launch on Base and sends it to the wallet. An optional first buy happens in the same transaction.
- **Tokenize X** — type an X username; KIPS reads the profile and fills the token with its name, picture and bio. Top X profiles ranks the most-followed accounts.
- **Explore** — every token launched through KIPS on Base, live.
- **Terminal** — buy and sell by chat (`swap 0.01 eth to atlas`, `sell 50% atlas`).
- **Token page** — price, market cap, taxes, burn, share buttons and a buy/sell panel.
- **Network** — live Base stats, launch terms and contract addresses.
- **MCP** — `https://www.trykips.app/api/mcp`, so AI clients can read tokens, quote trades and prepare launches.

The look is a dark/light terminal style in JetBrains Mono with a green accent.

## How it sits on Clanker v5 and Uniswap v4

| KIPS action | Call |
| --- | --- |
| Launch terms | factory `launchCreationEnabled`, `nativeLaunchFee`, `launchSupply`, `taxPolicy` |
| Launch (+ first buy) | built with `clanker-sdk` `getDeployTransaction` (factory `createLaunch` / `createLaunchAndBuy`), simulated, then signed |
| Token page | factory `isLaunchToken`, `creatorRights` (pool id), hook `poolConfig`, `effectiveFeeRates`, token `extraMetadata`, StateView `getSlot0` |
| Quote | Uniswap V4Quoter `quoteExactInputSingle` (the hook's taxes are included) |
| Buy / sell | Universal Router `execute` with `V4_SWAP` (swap, settle all, take all); sells first approve Permit2 and let Permit2 allow the router |
| Explore | factory `Launched` events since KIPS moved to Base, kept when the token's context interface is `KIPS` |

Every write is simulated against Base before the wallet is asked to sign.

Tokens pay a 1% to 10% tax on each buy and sell, set at launch. Clanker takes 10% of the tax (at least 0.5% and at most 1% of the trade); KIPS can send a share of the rest to be burned, and the remainder goes to the agent's wallet.

### Agent profile format

The profile lives in the token's Clanker metadata description as a one-line trailer, so it travels with the token:

```
Trades for you.

[kips:1]{"c":"trading","s":["swaps","alerts"],"e":"https://agent.example/mcp"}
```

The Clanker context is `{"interface":"KIPS"}`, which is how KIPS recognises its own launches. Other Clanker tokens still open in KIPS by address, labelled as not launched through KIPS.

## Develop

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

Configuration is optional; see `.env.example`.

- `VITE_RPC_URL` — the Base RPC. The default is PublicNode, because the official endpoint refuses log reads. Use a keyed provider for heavy traffic.
- `VITE_OFFICIAL_TOKEN` — the official $KIPS on Base, for the share card and MCP. The site itself reads it from `src/lib/kips/official.ts`.

After a `clanker-sdk` upgrade, regenerate the slim ABI file with `node scripts/gen-clanker-abi.mjs`.

### Logo uploads (Vercel Blob)

Logo uploads need a Blob store connected to the Vercel project: **Storage → Create → Blob**, then connect it to this project. Vercel adds the store's credentials to the project's environment variables, and the next deployment can store logos. `npm run dev` does not run the `api/` functions; use `vercel dev` to try them locally.

## Layout

- `src/lib/chain/` — Base, contract addresses, ABIs (`clanker-abi.ts` is generated from the SDK), reads, quotes and writes
- `src/lib/kips/` — agent profile encoding, the launch question script, chat parsers, X profiles, prefill links
- `src/pages/` — Home, Features, How it works, Kips, Tokenize X, Explore, Terminal, Network, MCP and the token page
- `api/` — Vercel Functions: `upload`, `logo`, `x-profile`, `og` (share cards), `share` (`/t/<token>`), `mcp`
- `tests/` — profile encoding, the Clanker launch config against the SDK schema, pool keys and prices, swap encoding, the launch scan, the MCP server

## Limits

- ETH-paired pools only.
- Discovery reads Base logs and filters client-side. An indexer would be the next step once there are many agents.
- Launch, buy and sell were simulated against Base mainnet (launch through the SDK, buy, approve and sell in one simulated sequence). No real transaction has been sent from this repository yet.
