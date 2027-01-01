import { useChainStats } from "../lib/chainStats";
import { fmt } from "../lib/format";

export function Ticker() {
  const { block, gasWei, env, online } = useChainStats();
  const items: [string, string][] = [
    ["Network", "X Layer"],
    ["Chain ID", "196"],
    ["Block", block !== null ? `#${block.toLocaleString("en-US")}` : "…"],
    ["Gas", gasWei !== null ? `${(Number(gasWei) / 1e9).toFixed(4)} gwei` : "…"],
    ["Launch fee", env ? (env.launchFee > 0n ? `${fmt(env.launchFee)} OKB` : "0 OKB") : "…"],
    ["Trading tax", env ? `${env.minTaxBps / 100}–${env.maxTaxBps / 100}%` : "…"],
    ["Launchpad", "Xeno"],
  ];
  const row = (hidden: boolean) => (
    <div className="ticker-row" aria-hidden={hidden || undefined}>
      {items.map(([k, v]) => (
        <span key={k}>
          <span className="ticker-k">{k}</span> <span className="ticker-v">{v}</span>
          <span className="ticker-sep">//</span>
        </span>
      ))}
      <span>
        <span className="ticker-v">Describe it. Ship it.</span>
        <span className="ticker-sep">//</span>
      </span>
    </div>
  );
  return (
    <div className="ticker">
      <span className={online ? "live" : "live off"}>{online ? "Live" : "Offline"}</span>
      <div className="ticker-track">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}
