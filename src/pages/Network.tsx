import { useState } from "react";
import { Corners, CopyButton, Leader, PageHead } from "../components/Ui";
import { useChainStats } from "../lib/chainStats";
import { errMsg, fmt, pct } from "../lib/format";
import { CLANKER, RPC_URL, UNISWAP, explorerLink } from "../lib/chain/chain";
import { useWallet } from "../lib/wallet";

const CONTRACTS: [string, string][] = [
  ["Clanker v5 launch factory", CLANKER.factory],
  ["Clanker tax hook", CLANKER.hook],
  ["Clanker fee escrow", CLANKER.escrow],
  ["Uniswap v4 pool manager", UNISWAP.poolManager],
  ["Uniswap Universal Router", UNISWAP.router],
  ["Uniswap v4 quoter", UNISWAP.quoter],
  ["Permit2", UNISWAP.permit2],
];

export function Network() {
  const { block, gasWei, env, online } = useChainStats();
  const { addNetwork } = useWallet();
  const [msg, setMsg] = useState("");

  return (
    <section className="wrap section">
      <PageHead n="05" label="Network" title="Built on Base.">
        KIPS launches on Clanker and trades on Uniswap v4, reading and writing Base directly from your browser. These
        numbers are live.
      </PageHead>

      <div className="net-grid">
        <Corners className="net-card">
          <h3>Chain</h3>
          <Leader k="status">
            <span className={online ? "accent" : "bad"}>{online ? "● online" : "● unreachable"}</span>
          </Leader>
          <Leader k="chain id">8453</Leader>
          <Leader k="block">{block !== null ? `#${block.toLocaleString("en-US")}` : "…"}</Leader>
          <Leader k="gas price">{gasWei !== null ? `${(Number(gasWei) / 1e9).toFixed(4)} gwei` : "…"}</Leader>
          <Leader k="currency">ETH</Leader>
          <Leader k="rpc">{RPC_URL.replace(/^https:\/\//, "")}</Leader>
          <div className="chip-row">
            <button
              className="chip chip-accent"
              onClick={() =>
                addNetwork().then(
                  () => setMsg("Base is set up in your wallet."),
                  (e) => setMsg(errMsg(e)),
                )
              }
            >
              Add to wallet
            </button>
            <CopyButton value={RPC_URL} label="Copy RPC" />
          </div>
          {msg && <p className="muted small">{msg}</p>}
        </Corners>

        <Corners className="net-card">
          <h3>Launch terms</h3>
          <Leader k="launches">{env ? (env.launchEnabled ? "open" : "paused") : "…"}</Leader>
          <Leader k="launch fee">{env ? `${fmt(env.launchFee)} ETH` : "…"}</Leader>
          <Leader k="supply">{env ? fmt(env.supply) : "…"}</Leader>
          <Leader k="trading tax">{env ? `${pct(env.minTaxBps)} to ${pct(env.maxTaxBps)}` : "…"}</Leader>
          <Leader k="clanker share">half the tax at 1%, up to 1% of a trade</Leader>
          <Leader k="liquidity">Uniswap v4, from the first block</Leader>
          <Leader k="launchpad">Clanker v5</Leader>
        </Corners>
      </div>

      <h2 className="sub-h">Contracts</h2>
      <ol className="index">
        {CONTRACTS.map(([name, addr], i) => {
          const url = explorerLink("address", addr);
          return (
            <li key={addr}>
              <div className="index-row">
                <span className="muted">{String(i + 1).padStart(2, "0")}</span>
                <strong>{name}</strong>
                <code className="muted addr">{addr}</code>
                <span className="chip-row tight">
                  {url && (
                    <a className="chip" href={url} target="_blank" rel="noopener noreferrer">
                      View
                    </a>
                  )}
                  <CopyButton value={addr} />
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
