import { useCallback, useEffect, useState } from "react";
import { formatUnits, type Address } from "viem";
import { safeUrl } from "../lib/kips/agent";
import { errMsg, fmt, parseAmount, pct, shortAddr } from "../lib/format";
import { NATIVE, explorerLink } from "../lib/chain/chain";
import { minWithSlippage, quoteBuy, quoteSell } from "../lib/chain/quote";
import { readBalances, readBuyLimit, readPool, readPoolState, readTokenMeta, type PoolInfo, type PoolState, type TokenMeta } from "../lib/chain/read";
import { buy, sell } from "../lib/chain/write";
import { useWallet } from "../lib/wallet";
import { CopyButton } from "../components/Ui";
import { isOfficial } from "../lib/kips/official";
import { BurnPanel } from "../components/Burn";
import { ShareButtons } from "../components/Share";
import { CurveMeter, Logo } from "./Explore";

const SLIPPAGE_BPS = 300n;
const REFRESH_MS = 8000;

export function AgentPage({ token }: { token: Address }) {
  const { account } = useWallet();
  const [pool, setPool] = useState<PoolInfo | null | undefined>(undefined);
  const [meta, setMeta] = useState<TokenMeta | null>(null);
  const [state, setState] = useState<PoolState | null>(null);
  const [balances, setBalances] = useState<{ eth: bigint; tokens: bigint; supply: bigint } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    Promise.all([readPool(token), readTokenMeta(token).catch(() => null)]).then(
      ([p, m]) => {
        if (!live) return;
        setPool(p);
        setMeta(m);
        if (m) document.title = `$${m.symbol} · ${m.name} on KIPS`;
      },
      (e) => live && setError(errMsg(e)),
    );
    return () => {
      live = false;
    };
  }, [token]);

  const refresh = useCallback(async () => {
    if (!pool) return;
    const [s, b] = await Promise.all([readPoolState(pool), account ? readBalances(token, account) : null]);
    setState(s);
    setBalances(b);
  }, [pool, account, token]);

  useEffect(() => {
    if (!pool) return;
    let live = true;
    const tick = () => refresh().catch((e) => live && setError(errMsg(e)));
    void tick();
    const id = setInterval(tick, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [pool, refresh]);

  const shell = (body: React.ReactNode) => (
    <section className="wrap section token-page">
      <p className="label crumbs">
        <a href="/explore">← explore</a> <span className="muted">/</span>{" "}
        <span className="accent">{meta ? `$${meta.symbol}` : shortAddr(token)}</span>
      </p>
      {body}
    </section>
  );

  if (error && pool === undefined) return shell(<p className="note bad">Could not read this token: {error}</p>);
  if (pool === undefined) return shell(<p className="muted">loading agent…</p>);
  if (pool === null) {
    return shell(
      <p className="note bad">
        <code>{token}</code> is not a Xeno token on X Layer, so KIPS cannot open it.
      </p>,
    );
  }

  const endpoint = meta?.profile ? safeUrl(meta.profile.endpoint) : null;
  const links = meta
    ? ([
        ["Website", meta.socials.website],
        ["X", meta.socials.twitter],
        ["Telegram", meta.socials.telegram],
        ["Discord", meta.socials.discord],
      ] as const)
        .map(([label, raw]) => [label, safeUrl(raw)] as const)
        .filter((l): l is readonly [typeof l[0], string] => l[1] !== null)
    : [];

  return shell(
    <div className="two">
      <section className="panel">
        <div className="row">
          <Logo url={meta?.logo ?? ""} symbol={meta?.symbol ?? "?"} />
          <div className="grow">
            <h1 className="token-name">{meta?.name ?? shortAddr(token)}</h1>
            <div className="muted">
              ${meta?.symbol ?? "?"} ·{" "}
              <a href={explorerLink("token", token)} target="_blank" rel="noopener noreferrer">
                {shortAddr(token)}
              </a>{" "}
              <CopyButton value={token} label="Copy" className="chip chip-sm" />
            </div>
          </div>
          {isOfficial(token) ? (
            <span className="tag accent">official</span>
          ) : meta?.profile ? (
            <span className="tag accent">{meta.profile.category === "profile" ? "x profile" : meta.profile.category}</span>
          ) : (
            <span className="tag">Token</span>
          )}
        </div>

        {meta?.profile?.category === "profile" && (
          <p className="note">
            A tokenized X profile. Anyone can tokenize a public profile, so this token is not created or endorsed by
            the account unless they launched it themselves.
          </p>
        )}
        {meta && !meta.kips && !isOfficial(token) && (
          <p className="note">This Xeno token was not launched through KIPS.</p>
        )}
        <p className="pre">{meta?.about || "No description."}</p>

        {meta && <ShareButtons token={token} symbol={meta.symbol} name={meta.name} />}

        {meta?.profile && meta.profile.skills.length > 0 && (
          <div className="tags">
            {meta.profile.skills.map((s) => (
              <span className="tag" key={s}>
                {s}
              </span>
            ))}
          </div>
        )}

        <dl>
          {endpoint && (
            <>
              <dt>Agent endpoint</dt>
              <dd>
                <a href={endpoint} target="_blank" rel="noopener noreferrer">
                  {endpoint}
                </a>
              </dd>
            </>
          )}
          <dt>Agent wallet (creator fee)</dt>
          <dd>
            <a href={explorerLink("address", pool.creatorFeeRecipient)} target="_blank" rel="noopener noreferrer">
              {shortAddr(pool.creatorFeeRecipient)}
            </a>
          </dd>
          <dt>Creator</dt>
          <dd>{shortAddr(pool.creator)}</dd>
          <dt>Trading tax</dt>
          <dd>{pct(pool.buyTaxBps)} on every buy and sell</dd>
          <dt>Creator fee</dt>
          <dd>{pool.creatorFeeBps > 0 ? `${pct(pool.creatorFeeBps)} of each trade` : "None (Xeno's No tax)"}</dd>
          <dt>Launchpad</dt>
          <dd>Xeno</dd>
        </dl>

        {links.length > 0 && (
          <div className="tags">
            {links.map(([label, url]) => (
              <a className="tag" key={label} href={url} target="_blank" rel="noopener noreferrer">
                {label} ↗
              </a>
            ))}
          </div>
        )}

        {isOfficial(token) && <BurnPanel token={token} symbol={meta?.symbol ?? "tokens"} />}
      </section>

      <aside className="panel">
        <h3>{state?.migrated ? "uniswap_v4_pool" : "xeno_curve"}</h3>
        <dl>
          <dt>Price</dt>
          <dd>{state ? `${fmt(state.priceWei, 6)} OKB` : "…"}</dd>
          <dt>Market cap</dt>
          <dd>{state ? `${fmt(state.marketCap)} OKB` : "…"}</dd>
          <dt>Curve</dt>
          <dd>{state ? (state.migrated ? "Migrated · liquidity locked" : `${fmt(state.raised)} / ${fmt(state.raiseTarget)} OKB raised`) : "…"}</dd>
          <dt>Tax</dt>
          <dd>{pct(pool.buyTaxBps)} buy · {pct(pool.sellTaxBps)} sell</dd>
          <dt>Network</dt>
          <dd>X Layer</dd>
        </dl>
        {state && !state.migrated && <CurveMeter raised={state.raised} target={state.raiseTarget} />}
        {state && !state.migrated && (
          <p className="muted small">When the curve raises its target, the token migrates in the same pool and its liquidity is locked for good.</p>
        )}

        {pool.quote !== NATIVE ? (
          <p className="note">This pool is paired with a token other than OKB. KIPS only trades OKB pairs for now.</p>
        ) : (
          <Trade pool={pool} state={state} symbol={meta?.symbol ?? "tokens"} balances={balances} onDone={refresh} />
        )}
        {error && <p className="note bad">{error}</p>}
      </aside>
    </div>,
  );
}

type Quote = { side: "buy" | "sell"; amount: bigint; out: bigint; min: bigint } | { error: string } | null;

function Trade(props: { pool: PoolInfo; state: PoolState | null; symbol: string; balances: { eth: bigint; tokens: bigint } | null; onDone: () => Promise<void> }) {
  const { pool, state, symbol, balances, onDone } = props;
  const { account, connect, getClient } = useWallet();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState<Quote>(null);
  const [quoting, setQuoting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const amount = parseAmount(input);

  // Quotes use the pool's latest price; a buy during the anti-sniper period is checked against its limit.
  useEffect(() => {
    if (amount === null || amount === 0n || !state) {
      setQuote(null);
      return;
    }
    let live = true;
    setQuoting(true);
    const t = setTimeout(async () => {
      try {
        const q = side === "buy" ? quoteBuy(pool, state, amount) : quoteSell(pool, state, amount);
        if (side === "buy") {
          const limit = await readBuyLimit(pool.token).catch(() => null);
          if (limit?.active && q.amountOut > limit.maxTokens) {
            throw new Error(`The anti-sniper period limits buys right now to about ${fmt(limit.maxTokens)} ${symbol}. Try a smaller amount or wait a few seconds.`);
          }
        }
        if (live) setQuote({ side, amount, out: q.amountOut, min: minWithSlippage(q.amountOut, SLIPPAGE_BPS) });
      } catch (e) {
        if (live) setQuote({ error: errMsg(e) });
      } finally {
        if (live) setQuoting(false);
      }
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [amount, side, pool, state, symbol]);

  const balance = balances ? (side === "buy" ? balances.eth : balances.tokens) : null;
  const overBalance = amount !== null && balance !== null && amount > balance;
  const current = quote && !("error" in quote) && quote.side === side && quote.amount === amount ? quote : null;
  const ready = !!account && current !== null && !overBalance && !busy && !quoting;

  async function submit() {
    if (!account || !current) return;
    setBusy(true);
    setStatus(null);
    try {
      const wallet = await getClient();
      if (current.side === "buy") await buy(wallet, account, pool, current.amount, current.min);
      else await sell(wallet, account, pool, current.amount, current.min);
      setInput("");
      setStatus({ ok: true, text: current.side === "buy" ? "Buy confirmed." : "Sell confirmed." });
      await onDone();
    } catch (e) {
      setStatus({ ok: false, text: errMsg(e) });
    } finally {
      setBusy(false);
    }
  }

  const inUnit = side === "buy" ? "OKB" : symbol;
  const outUnit = side === "buy" ? symbol : "OKB";
  const taxBps = side === "buy" ? pool.buyTaxBps : pool.sellTaxBps;

  return (
    <div className="trade">
      <div className="seg full">
        <button className={side === "buy" ? "on" : ""} onClick={() => (setSide("buy"), setInput(""))}>
          Buy
        </button>
        <button className={side === "sell" ? "on" : ""} onClick={() => (setSide("sell"), setInput(""))}>
          Sell
        </button>
      </div>
      <label className="field">
        <span>
          Amount ({inUnit})
          {balance !== null && (
            <em>
              balance {fmt(balance)}
              {side === "sell" && balance > 0n && (
                <button type="button" className="link" onClick={() => setInput(formatUnits(balance, 18))}>
                  max
                </button>
              )}
            </em>
          )}
        </span>
        <input inputMode="decimal" value={input} onChange={(e) => setInput(e.target.value)} placeholder="0.0" />
      </label>

      {quote && "error" in quote && <p className="note bad">{quote.error}</p>}
      {quoting && !current && <p className="muted small">Quoting on X Layer…</p>}
      {current && (
        <dl>
          <dt>You receive about</dt>
          <dd>
            {fmt(current.out)} {outUnit}
          </dd>
          <dt>Tax (included)</dt>
          <dd>{pct(taxBps)}</dd>
          <dt>Max slippage</dt>
          <dd>{pct(SLIPPAGE_BPS)}</dd>
        </dl>
      )}
      {side === "sell" && current && (
        <p className="muted small">The first sell of a token asks your wallet for two approvals, then the sell.</p>
      )}
      {overBalance && <p className="note bad">Amount is more than your balance.</p>}

      {account ? (
        <button className="btn primary full" disabled={!ready} onClick={() => void submit()}>
          {busy ? "Confirm in wallet…" : side === "buy" ? `Buy ${symbol}` : `Sell ${symbol}`}
        </button>
      ) : (
        <button className="btn primary full" onClick={() => connect().catch((e) => setStatus({ ok: false, text: errMsg(e) }))}>
          Connect wallet to trade
        </button>
      )}
      {status && <p className={status.ok ? "note good" : "note bad"}>{status.text}</p>}
    </div>
  );
}
