import { useEffect, useState } from "react";
import type { Address } from "viem";
import { fmt, pct } from "../lib/format";
import { explorerLink } from "../lib/chain/chain";
import { readBurned, type BurnStats } from "../lib/chain/read";

const REFRESH_MS = 60_000;

/** Burned total for `token`, re-read every minute. Null until the first read. */
export function useBurned(token: Address): BurnStats | null {
  const [stats, setStats] = useState<BurnStats | null>(null);
  useEffect(() => {
    let live = true;
    const tick = () => readBurned(token).then((s) => live && setStats(s), () => undefined);
    void tick();
    const id = setInterval(tick, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [token]);
  return stats;
}

/** One-line burn summary for a token card. */
export function BurnLine({ token, symbol }: { token: Address; symbol: string }) {
  const stats = useBurned(token);
  return (
    <div className="burn-line">
      <span className="burn-flame" aria-hidden>
        🔥
      </span>
      <span className="muted">burned</span>
      <strong>{stats ? `${fmt(stats.burned)} ${symbol}` : "…"}</strong>
      {stats && <span className="burn-pct">{pct(stats.bps)} of supply</span>}
    </div>
  );
}

/** Burn total and share of supply, for a token page. */
export function BurnPanel({ token, symbol }: { token: Address; symbol: string }) {
  const stats = useBurned(token);
  const share = stats ? Math.min(Number(stats.bps) / 100, 100) : 0;
  return (
    <div className="burn">
      <div className="burn-head">
        <h3>
          <span aria-hidden>🔥</span> burn
        </h3>
        <span className="muted small">Burned supply is gone for good.</span>
      </div>
      <div className="burn-total">
        <strong>{stats ? fmt(stats.burned) : "…"}</strong>
        <span>{symbol} burned</span>
      </div>
      <div className="meter burn-meter" role="progressbar" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100}>
        <div style={{ width: `${Math.max(share, stats && stats.burned > 0n ? 0.6 : 0)}%` }} />
      </div>
      <p className="muted small">{stats ? `${pct(stats.bps)} of the 1B supply` : "Reading X Layer…"}</p>
      <p className="muted small">
        Sent to 0x…dEaD, where no one holds the key.{" "}
        <a href={`${explorerLink("token", token)}`} target="_blank" rel="noopener noreferrer">
          See every transfer ↗
        </a>
      </p>
    </div>
  );
}
