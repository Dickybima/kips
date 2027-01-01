import { useCallback, useEffect, useRef, useState } from "react";
import { routeParams } from "../lib/kips/prefill";
import { getAddress, isAddress, type Address } from "viem";
import { ArrowUp, Sparkle } from "../components/Icons";
import { Label } from "../components/Ui";
import { OFFICIAL_TOKEN, isOfficial } from "../lib/kips/official";
import { isHidden } from "../lib/kips/hidden";
import { parseTrade, type TradeIntent } from "../lib/kips/trade-intent";
import { errMsg, fmt, parseAmount, pct, shortAddr } from "../lib/format";
import { NATIVE, publicClient } from "../lib/chain/chain";
import { minWithSlippage, quoteBuy, quoteSell } from "../lib/chain/quote";
import { readBalances, readPool, readPoolState, readRegistry, readTokenMeta, type PoolInfo } from "../lib/chain/read";
import { buy, sell } from "../lib/chain/write";
import { useWallet } from "../lib/wallet";

/** Keep a little OKB back for gas when someone buys with their whole balance. */
const GAS_RESERVE = 2n * 10n ** 14n;

interface TokenRef {
  token: Address;
  /** Read when the token is first traded or priced. */
  pool: PoolInfo | null;
  symbol: string;
  name: string;
  official: boolean;
}

interface Order {
  side: "buy" | "sell";
  ref: TokenRef & { pool: PoolInfo };
  amountIn: bigint;
  expectedOut: bigint;
  minOut: bigint;
  taxBps: number;
}

type Tone = "plain" | "ok" | "err" | "dim";
interface Msg {
  who: "kips" | "you";
  text: string;
  tone?: Tone;
  href?: string;
}

const EXAMPLES = ["swap 0.01 okb to atlas", "buy atlas with 0.05 okb", "sell 50% atlas", "price atlas", "balance"];

const HELP = [
  "swap 0.1 okb to atlas    buy with OKB",
  "buy atlas with 0.1 okb   same thing",
  "sell 50% atlas           sell a share of your bag",
  "swap 1000 atlas to okb   sell an exact amount",
  "sell all atlas           sell everything",
  "price atlas              price, market cap, taxes",
  "balance [atlas]          your OKB and token balances",
  "slippage 3%              set max slippage (now {S})",
  "confirm / cancel         execute or drop the quoted order",
  "Tokens: the ticker of a KIPS agent, or any Xeno token's 0x address on X Layer.",
].join("\n");

export function Terminal() {
  const { account, connect, getClient } = useWallet();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  // A filled-in link (/terminal?cmd=...) types the order in; the person still sends and confirms it.
  const [input, setInput] = useState(() => (routeParams().get("cmd") ?? "").slice(0, 200));
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState<Order | null>(null);
  const [slippageBps, setSlippageBps] = useState(300n);
  const orderRef = useRef<Order | null>(null);
  orderRef.current = order;
  const registry = useRef<Map<string, TokenRef>>(new Map());
  const scanning = useRef<Promise<void> | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const greeted = useRef(false);

  const say = useCallback((who: Msg["who"], text: string, tone: Tone = "plain", href?: string) => {
    setMsgs((m) => [...m, { who, text, tone, href }]);
  }, []);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [msgs]);

  async function refFor(token: Address): Promise<(TokenRef & { pool: PoolInfo }) | null> {
    const [pool, meta] = await Promise.all([readPool(token), readTokenMeta(token).catch(() => null)]);
    if (!pool) return null;
    return {
      token,
      pool,
      symbol: meta?.symbol ?? "TOKEN",
      name: meta?.name ?? shortAddr(token),
      official: isOfficial(token),
    };
  }

  // Tickers known to the terminal: the official token, then every KIPS agent.
  useEffect(() => {
    if (greeted.current) return;
    greeted.current = true;
    say(
      "kips",
      "This is the KIPS terminal. Trade KIPS agent tokens on X Layer by chat, e.g. swap 0.01 okb to atlas. Every order is quoted from its Xeno pool and simulated before your wallet is asked to sign. Type help for all commands.",
    );
    scanning.current = (async () => {
      const off = OFFICIAL_TOKEN ? await refFor(OFFICIAL_TOKEN).catch(() => null) : null;
      if (off) registry.current.set(off.symbol.toUpperCase(), off);
      // Newest first, so a reused ticker points at the latest KIPS agent.
      for (const a of [...(await readRegistry())].reverse()) {
        const sym = a.symbol.toUpperCase();
        if (isHidden(a.token) || (off && sym === off.symbol.toUpperCase())) continue; // the official token wins its ticker
        registry.current.set(sym, { token: a.token, pool: null, symbol: a.symbol, name: a.name, official: false });
      }
    })().catch(() => {});
  }, [say]);

  async function resolve(ref: string): Promise<(TokenRef & { pool: PoolInfo }) | null> {
    if (isAddress(ref)) {
      const r = await refFor(getAddress(ref));
      if (!r) say("kips", `${shortAddr(ref)} is not a Xeno token on X Layer.`, "err");
      return r;
    }
    let hit = registry.current.get(ref.toUpperCase());
    if (!hit && scanning.current) {
      say("kips", "Looking up that ticker…", "dim");
      await scanning.current;
      hit = registry.current.get(ref.toUpperCase());
    }
    if (!hit) {
      say("kips", `No KIPS token with the ticker $${ref}. Use the contract address instead (swap 0.1 okb to 0x…).`, "err");
      return null;
    }
    if (hit.pool) return { ...hit, pool: hit.pool };
    const fresh = await refFor(hit.token);
    if (fresh) registry.current.set(ref.toUpperCase(), fresh);
    return fresh;
  }

  function tradable(r: TokenRef & { pool: PoolInfo }): boolean {
    if (r.pool.quote !== NATIVE) {
      say("kips", `$${r.symbol} is paired with a token other than OKB. The terminal trades OKB pairs only.`, "err");
      return false;
    }
    return true;
  }

  async function quote(intent: Extract<TradeIntent, { kind: "buy" | "sell" }>) {
    if (!account) {
      say("kips", "Connect a wallet first: use Connect Wallet at the top.", "err");
      void connect();
      return;
    }
    const r = await resolve(intent.token);
    if (!r || !tradable(r)) return;
    const bal = await readBalances(r.token, account);

    if (intent.kind === "buy") {
      const eth = parseAmount(intent.eth);
      if (eth === null) return say("kips", "That OKB amount doesn't look right.", "err");
      if (eth + GAS_RESERVE > bal.eth) return say("kips", `Not enough OKB: you have ${fmt(bal.eth)} OKB (keep a little for gas).`, "err");
      const q = quoteBuy(r.pool, await readPoolState(r.pool), eth);
      const o: Order = { side: "buy", ref: r, amountIn: eth, expectedOut: q.amountOut, minOut: minWithSlippage(q.amountOut, slippageBps), taxBps: r.pool.buyTaxBps };
      setOrder(o);
      say("kips", [
        `Quote: buy $${r.symbol}${r.official ? " (official)" : ""}`,
        `you pay      ${fmt(eth)} OKB`,
        `you get      ~${fmt(q.amountOut)} ${r.symbol}`,
        `min out      ${fmt(o.minOut)} ${r.symbol} (${pct(slippageBps)} slippage)`,
        `tax          ${pct(r.pool.buyTaxBps)}, already in the quote`,
        "",
        "Type confirm to sign, or cancel.",
      ].join("\n"), "ok");
      return;
    }

    const a = intent.amount;
    const tokensIn =
      a.kind === "all" ? bal.tokens
      : a.kind === "pct" ? (bal.tokens * BigInt(Math.round(a.pct * 100))) / 10_000n
      : parseAmount(a.amount);
    if (tokensIn === null || tokensIn <= 0n) return say("kips", bal.tokens === 0n ? `You don't hold any $${r.symbol}.` : "That amount doesn't look right.", "err");
    if (tokensIn > bal.tokens) return say("kips", `You only hold ${fmt(bal.tokens)} ${r.symbol}.`, "err");
    const q = quoteSell(r.pool, await readPoolState(r.pool), tokensIn);
    const o: Order = { side: "sell", ref: r, amountIn: tokensIn, expectedOut: q.amountOut, minOut: minWithSlippage(q.amountOut, slippageBps), taxBps: r.pool.sellTaxBps };
    setOrder(o);
    say("kips", [
      `Quote: sell $${r.symbol}${r.official ? " (official)" : ""}`,
      `you sell     ${fmt(tokensIn)} ${r.symbol}`,
      `you get      ~${fmt(q.amountOut, 6)} OKB`,
      `min out      ${fmt(o.minOut, 6)} OKB (${pct(slippageBps)} slippage)`,
      `tax          ${pct(r.pool.sellTaxBps)}, already in the quote`,
      "",
      "Type confirm to sign, or cancel. A first sell asks for two approvals before the trade.",
    ].join("\n"), "ok");
  }

  async function execute() {
    const o = orderRef.current;
    if (!o) return say("kips", "There's no order to confirm. Ask for a quote first, e.g. swap 0.01 okb to atlas.", "dim");
    if (!account) return say("kips", "Connect a wallet first.", "err");
    say("kips", "Simulating on X Layer, then confirm in your wallet…", "dim");
    try {
      const wallet = await getClient();
      const hash =
        o.side === "buy"
          ? await buy(wallet, account, o.ref.pool, o.amountIn, o.minOut)
          : await sell(wallet, account, o.ref.pool, o.amountIn, o.minOut);
      setOrder(null);
      const bal = await readBalances(o.ref.token, account);
      say("kips", `Done. ${o.side === "buy" ? "Bought" : "Sold"} $${o.ref.symbol} (tx ${shortAddr(hash)}).\nYou now hold ${fmt(bal.tokens)} ${o.ref.symbol} and ${fmt(bal.eth)} OKB.`, "ok");
      say("kips", `Open the $${o.ref.symbol} page →`, "plain", `/agent/${o.ref.token}`);
    } catch (e) {
      say("kips", `${errMsg(e)}\nNothing was traded. Ask for a fresh quote to try again.`, "err");
      setOrder(null);
    }
  }

  async function price(token: string) {
    const r = await resolve(token);
    if (!r) return;
    const st = await readPoolState(r.pool);
    say("kips", [
      `$${r.symbol} · ${r.name}${r.official ? " (official)" : ""}`,
      `price        ${fmt(st.priceWei, 6)} OKB`,
      `market cap   ${fmt(st.marketCap)} OKB`,
      `tax          ${pct(st.buyTaxBps)} buy · ${pct(st.sellTaxBps)} sell`,
      `pool         ${st.migrated ? "Uniswap v4 on X Layer (migrated)" : `Xeno curve · ${fmt(st.raised)} / ${fmt(st.raiseTarget)} OKB raised`}`,
      `contract     ${r.token}`,
    ].join("\n"));
  }

  async function balance(token: string | null) {
    if (!account) return say("kips", "Connect a wallet first.", "err");
    const eth = await publicClient.getBalance({ address: account });
    if (!token) return say("kips", `${shortAddr(account)} holds ${fmt(eth)} OKB. Ask balance atlas for a token.`);
    const r = await resolve(token);
    if (!r) return;
    const b = await readBalances(r.token, account);
    say("kips", `${shortAddr(account)} holds ${fmt(b.tokens)} ${r.symbol} and ${fmt(eth)} OKB.`);
  }

  async function handle(raw: string) {
    const text = raw.trim();
    if (!text) return;
    say("you", text);
    const cmd = text.toLowerCase();
    if (cmd === "help") return say("kips", HELP.replace("{S}", pct(slippageBps)), "dim");
    if (cmd === "confirm" || cmd === "yes" || cmd === "y") return execute();
    if (cmd === "cancel" || cmd === "no" || cmd === "n") {
      if (!orderRef.current) return say("kips", "There's nothing to cancel.", "dim");
      setOrder(null);
      return say("kips", "Order cancelled. Nothing was sent.", "dim");
    }
    const sl = cmd.match(/^slippage (\d+(?:\.\d+)?)%?$/);
    if (sl) {
      const bps = Math.round(Number(sl[1]) * 100);
      if (bps < 10 || bps > 5000) return say("kips", "Pick a slippage between 0.1% and 50%.", "err");
      setSlippageBps(BigInt(bps));
      return say("kips", `Max slippage set to ${pct(bps)}. It applies to the next quote.`, "ok");
    }
    const intent = parseTrade(text);
    if (!intent) return say("kips", "I didn't catch that. Try swap 0.01 okb to atlas, sell 50% atlas, or type help.", "dim");
    setOrder(null); // a new request replaces any pending quote
    if (intent.kind === "price") return price(intent.token);
    if (intent.kind === "balance") return balance(intent.token);
    return quote(intent);
  }

  function submit(text = input) {
    if (busy || !text.trim()) return;
    setInput("");
    setBusy(true);
    handle(text)
      .catch((e) => say("kips", errMsg(e), "err"))
      .finally(() => {
        setBusy(false);
        field.current?.focus();
      });
  }

  return (
    <div className="lab">
      <aside className="lab-side">
        <Label n="06">Terminal</Label>
        <h1>Trade by chat.</h1>
        <p className="muted">
          Buy and sell KIPS agent tokens on X Layer with one line. Every order is quoted from its Xeno pool and
          simulated before your wallet signs.
        </p>
        <p className="lab-h">// try one</p>
        <div className="lab-examples">
          {EXAMPLES.map((ex) => (
            <button key={ex} className="lab-box lab-ex" onClick={() => submit(ex)} disabled={busy}>
              <span className="accent">›</span> {ex}
            </button>
          ))}
        </div>
        <p className="muted small">
          Commands: <b>confirm</b>, <b>cancel</b>, <b>slippage 3%</b>, <b>help</b>. Trades go through Uniswap v4; the
          token's tax is already in every quote.
        </p>
      </aside>

      <section className="lab-chat">
        <div className="lab-log" ref={log} aria-live="polite">
          {msgs.map((m, i) => (
            <div key={i} className={`bubble ${m.who} ${m.tone ?? "plain"}`}>
              {m.who === "kips" && <span className="bubble-who">terminal</span>}
              {m.href ? <a href={m.href}>{m.text}</a> : <span className="bubble-text">{m.text}</span>}
            </div>
          ))}
          {busy && <div className="bubble kips dim thinking">Working</div>}
        </div>
        <form
          className="lab-input"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Sparkle className="accent" />
          <textarea
            ref={field}
            rows={1}
            value={input}
            placeholder="swap 0.01 okb to atlas…"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit((e.target as HTMLTextAreaElement).value);
              }
            }}
            disabled={busy}
            aria-label="Trade command"
            autoFocus
          />
          <button className="send" disabled={busy || !input.trim()} aria-label="Send">
            <ArrowUp />
          </button>
        </form>
      </section>

      <aside className="lab-blueprint">
        <div className="bp">
          <div className="bp-bar">
            <i />
            <i />
            <i className={order ? "on" : ""} />
            <span>order.json</span>
          </div>
          {order ? (
            <pre className="bp-json">
              {JSON.stringify(
                {
                  side: order.side,
                  token: `$${order.ref.symbol}`,
                  contract: shortAddr(order.ref.token),
                  [order.side === "buy" ? "pay_okb" : "sell_tokens"]: fmt(order.amountIn, 6),
                  [order.side === "buy" ? "receive_tokens" : "receive_okb"]: `~${fmt(order.expectedOut, 6)}`,
                  min_out: fmt(order.minOut, 6),
                  slippage: pct(slippageBps),
                  tax: pct(order.taxBps),
                  network: "X Layer",
                },
                null,
                2,
              )}
            </pre>
          ) : (
            <p className="bp-empty muted">Ask for a quote and your order shows up here.</p>
          )}
          <div className="bp-foot">
            <button className="btn btn-solid full" onClick={() => submit("confirm")} disabled={busy || !order}>
              {order ? `Confirm ${order.side}` : "No order yet"}
            </button>
            {order && (
              <button className="btn btn-ghost full" onClick={() => submit("cancel")} disabled={busy}>
                Cancel
              </button>
            )}
            <p className="muted small">Max slippage {pct(slippageBps)} · type slippage 5% to change</p>
          </div>
        </div>
      </aside>
    </div>
  );
}
