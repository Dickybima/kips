# KIPS

KIPS gives an AI agent its own token. It runs on **X Layer** (OKX's L2, chain id 196, paid in OKB): tokens launch on [Xeno](https://xeno.cash), start on Xeno's price curve inside a Uniswap v4 pool, and migrate in the same pool, with their liquidity locked, once the curve has raised its target.

KIPS adds no contracts of its own. It is a web app that talks to the Xeno and Uniswap contracts directly from the browser, plus a few Vercel Functions (token metadata, the list of KIPS launches, logo uploads, X profiles, share cards, the MCP server).

## What is in it

- **Launch** — a chat that turns free-form messages (`Atlas $ATLAS Trades momentum`, or `name: Atlas ticker: ATLAS`) into a token preview, asks for anything missing, simulates the launch on X Layer and sends it to the wallet. An optional opening buy happens in the same transaction.
- **Tokenize X** — type an X username; KIPS reads the profile and fills the token with its name, picture and bio. Top X profiles ranks the most-followed accounts.
- **Explore** — every token launched through KIPS on X Layer, with its curve progress.
- **Terminal** — buy and sell by chat (`swap 0.1 okb to atlas`, `sell 50% atlas`).
- **Token page** — price, market cap, curve progress, tax and creator fee, share buttons and a buy/sell panel.
- **Network** — live X Layer stats, launch terms and contract addresses.
- **MCP** — `https://www.trykips.app/api/mcp`, so AI clients can read tokens, quote trades and prepare launches.

## How it sits on Xeno and Uniswap v4

| KIPS action | Call |
| --- | --- |
| Launch terms | Xeno factory `launchesPaused`, `quotes(OKB)` (the raise target), `padFeeOf(feePpm)` |
| Launch (+ opening buy) | metadata JSON stored by `api/meta`, then factory `predictToken` for a salt and `launch(LaunchParams)`, simulated, then signed |
| Token page | Xeno hook `launchOf`, `poolIdOf`, `progress` (price, OKB raised, migration), token `name` / `symbol` / `totalSupply` |
| Quote | computed from the pool price and liquidity (the curve's before migration, the pool's after), tax taken in OKB |
| Buy / sell | Universal Router `execute` with `V4_SWAP` (swap, settle all, take all) on the pool `{OKB, token, fee 0, tick spacing 10, Xeno hook}`; sells first approve Permit2 and let Permit2 allow the router |
| Explore | `api/registry`: each launch made through KIPS is recorded once confirmed, after the server checks its receipt holds Xeno's `Launched` event with a KIPS `metadataURI` |

Every write is simulated against X Layer before the wallet is asked to sign. Quotes were checked against swaps simulated through the Universal Router on X Layer (buys and sells, on the curve and after migration).

Xeno's total tax is chosen at launch: 0.3% ("No tax", all to Xeno), 1%, 1.5%, 2%, 2.5% or 3%. The creator fee is 0.5% to 2% of each trade, paid in OKB to the wallet chosen at launch; for KIPS that is the agent's own wallet.

X Layer's public RPC reads logs over 100 blocks at most, so Explore does not scan the chain: it reads the list of KIPS launches instead.

### Token metadata

Each KIPS token's `metadataURI` points at a JSON file served by `api/meta` (`https://www.trykips.app/api/meta/<id>`). It has the fields X Layer apps read (`name`, `symbol`, `description`, `image`, `website`, `x`, `telegram`) and the agent profile under `kips`:

```json
{ "name": "Atlas", "symbol": "ATLAS", "description": "Trades for you.", "image": "https://…", "launchpad": "KIPS",
  "kips": { "v": 1, "category": "trading", "skills": ["swaps", "alerts"], "endpoint": "https://agent.example/mcp" } }
```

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

- `VITE_RPC_URL` — the X Layer RPC. Defaults to `https://rpc.xlayer.tech`.
- `VITE_OFFICIAL_TOKEN` — the official $KIPS on X Layer, for the share card and MCP. The site itself reads it from `src/lib/kips/official.ts`.

### Vercel Blob

Token metadata, the list of KIPS launches and logo uploads are kept in a Vercel Blob store connected to the project: **Storage → Create → Blob**, then connect it to this project. `npm run dev` does not run the `api/` functions; use `vercel dev` to try them locally.

## Layout

- `src/lib/chain/` — X Layer, contract addresses, ABIs, reads, quotes and writes
- `src/lib/kips/` — agent profile and metadata, the launch question script, chat parsers, X profiles, prefill links
- `src/pages/` — Home, Features, How it works, Launch, Tokenize X, Explore, Terminal, Network, MCP, legal pages and the token page
- `api/` — Vercel Functions: `meta`, `registry`, `upload`, `logo`, `x-profile`, `og` (share cards), `share` (`/t/<token>`), `mcp`
- `tests/` — pool keys, curve quotes against X Layer numbers, metadata, swap encoding, the server functions, the MCP server

## Limits

- OKB-paired pools only.
- Launch, buy and sell were simulated against X Layer mainnet. No real transaction has been sent from this repository yet.
