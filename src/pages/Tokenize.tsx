import { useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { ArrowRight, XLogo } from "../components/Icons";
import { Corners, PageHead } from "../components/Ui";
import { TopProfiles } from "../components/TopProfiles";
import { routeParams } from "../lib/kips/prefill";
import { ShareButtons } from "../components/Share";
import { LIMITS, byteLength, validateLaunchForm } from "../lib/kips/agent";
import {
  XProfileError,
  avatarToLogo,
  compactCount,
  fetchXProfile,
  parseHandle,
  profileForm,
  tickerFromHandle,
  xUrl,
  type XProfile,
} from "../lib/kips/xprofile";
import { useChainStats } from "../lib/chainStats";
import { errMsg, fmt, launchFeeText, parseAmount, shortAddr } from "../lib/format";
import type { LaunchEnv } from "../lib/chain/read";
import { prepareLaunch, uploadMetadata, waitForLaunch } from "../lib/chain/write";
import { recordLaunch } from "../lib/chain/read";
import { useWallet } from "../lib/wallet";

const SLIPPAGE_BPS = 500n;
/** Total tax on every buy and sell: Xeno's usual 3%, of which 2% of each trade is the creator fee for the launcher's wallet. */
const TAX_BPS = 300;

type Line = { text: string; tone: "dim" | "ok" | "err"; href?: string };

export function Tokenize() {
  const { account, connect, getClient } = useWallet();
  const { env: sharedEnv } = useChainStats();
  const [env, setEnv] = useState<LaunchEnv | null>(null);
  const [query, setQuery] = useState("");
  const [profile, setProfile] = useState<XProfile | null>(null);
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [buy, setBuy] = useState("");
  const [finding, setFinding] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launched, setLaunched] = useState<Address | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [launches, setLaunches] = useState(0);
  const field = useRef<HTMLInputElement>(null);

  const log = (text: string, tone: Line["tone"] = "dim", href?: string) => setLines((l) => [...l, { text, tone, href }]);

  // Launch settings are the same for every wallet.
  useEffect(() => setEnv(sharedEnv), [sharedEnv]);

  // A filled-in link (/tokenize?u=jack) looks the profile up; launching still waits for the person.
  const linked = useRef(false);
  useEffect(() => {
    if (linked.current) return;
    linked.current = true;
    const u = routeParams().get("u");
    if (u) {
      setQuery(u);
      void find(u);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function find(raw = query) {
    const handle = parseHandle(raw);
    if (!handle) {
      setLines([{ text: "Type an X username, like @jack or x.com/jack.", tone: "err" }]);
      return;
    }
    setFinding(true);
    setProfile(null);
    setLaunched(null);
    setLines([{ text: `Looking up @${handle} on X…`, tone: "dim" }]);
    try {
      const p = await fetchXProfile(handle);
      setProfile(p);
      setName(p.name);
      setSymbol(tickerFromHandle(p.handle));
      setLines([{ text: `Found @${p.handle}. Check the name and ticker, then launch.`, tone: "ok" }]);
    } catch (e) {
      setLines([{ text: e instanceof XProfileError ? e.message : errMsg(e), tone: "err" }]);
    } finally {
      setFinding(false);
    }
  }

  async function launch() {
    if (!profile) return;
    if (!account) {
      log("Connect a wallet first, then press Launch token again.", "err");
      return void connect().catch(() => undefined);
    }
    const e = env;
    if (!e) return log("Still reading X Layer. Try again in a moment.", "err");
    if (!e.launchEnabled) return log("Xeno has paused launches for now. Try again later.", "err");
    const initialBuy = buy.trim() ? parseAmount(buy) : 0n;
    if (initialBuy === null) return log("The opening buy must be an OKB amount, for example 0.1.", "err");

    setLaunching(true);
    try {
      log("Saving the profile picture…");
      const logo = await avatarToLogo(profile.avatar);
      const form = profileForm(profile, { name, symbol, logo });
      const problems = validateLaunchForm(form);
      if (problems.length) {
        problems.forEach((p) => log(p, "err"));
        return;
      }
      log("Saving the token details, then checking the launch on X Layer…");
      const metadataURI = await uploadMetadata(form);
      const p = await prepareLaunch(
        { form, account, creatorFeeRecipient: account, taxBps: TAX_BPS, guardSeconds: 0, initialBuy, slippageBps: SLIPPAGE_BPS },
        metadataURI,
      );
      const got = p.tokensOut > 0n ? ` and get about ${fmt(p.tokensOut)} ${form.symbol}` : "";
      log(`Looks good. Approve in your wallet: you pay ${fmt(p.value)} OKB${got}, plus gas.`);
      const hash = await p.send(await getClient());
      log(`Sent ${shortAddr(hash)}. Waiting for X Layer to confirm…`);
      const token = await waitForLaunch(hash);
      void recordLaunch(hash);
      setLaunched(token);
      setLaunches((n) => n + 1);
      log(`$${form.symbol} is live at ${token}`, "ok");
      log("Open the token page →", "ok", `/agent/${token}`);
    } catch (err) {
      log(`${errMsg(err)}\nNothing was launched.`, "err");
    } finally {
      setLaunching(false);
    }
  }

  const symbolOk = symbol.trim() !== "" && !/\s/.test(symbol) && byteLength(symbol.trim()) <= LIMITS.symbol;
  const nameOk = name.trim() !== "" && byteLength(name.trim()) <= LIMITS.name;

  return (
    <section className="wrap section tokenize">
      <PageHead n="04" label="Tokenize X" title="Tokenize any X profile.">
        Type a username. KIPS reads the profile and turns it into a token on X Layer: the name, the picture
        and the bio, ready to trade.
      </PageHead>

      <form
        className="tx-search"
        onSubmit={(e) => {
          e.preventDefault();
          void find();
        }}
      >
        <span className="tx-at">@</span>
        <input
          ref={field}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="username or x.com link"
          aria-label="X username"
          autoComplete="off"
          spellCheck={false}
          disabled={finding || launching}
          autoFocus
        />
        <button className="btn btn-solid" disabled={finding || launching || !query.trim()}>
          {finding ? "Looking up…" : "Find profile"}
        </button>
      </form>

      {profile && (
        <Corners className="tx-card" accent>
          <div className="tx-banner" style={profile.banner ? { backgroundImage: `url(${profile.banner})` } : undefined} />
          <div className="tx-head">
            {profile.avatar ? (
              <img className="tx-avatar" src={profile.avatar} alt="" referrerPolicy="no-referrer" />
            ) : (
              <span className="tx-avatar tx-avatar-ph">{profile.handle.slice(0, 2).toUpperCase()}</span>
            )}
            <div className="grow">
              <strong className="tx-name">
                {profile.name}
                {profile.verified && <span className="tx-check" title="Verified on X">✓</span>}
              </strong>
              <a className="muted small" href={xUrl(profile.handle)} target="_blank" rel="noopener noreferrer">
                @{profile.handle} ↗
              </a>
            </div>
            <span className="badge">x profile</span>
          </div>
          {profile.bio && <p className="tx-bio">{profile.bio}</p>}
          <p className="muted small">{compactCount(profile.followers)} followers on X</p>

          <div className="tx-fields">
            <label>
              <span className="muted small">Token name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} disabled={launching || !!launched} maxLength={64} />
            </label>
            <label>
              <span className="muted small">Ticker</span>
              <input
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.replace(/^\$/, "").toUpperCase())}
                disabled={launching || !!launched}
                maxLength={16}
              />
            </label>
            <label>
              <span className="muted small">Opening buy (OKB, optional)</span>
              <input value={buy} onChange={(e) => setBuy(e.target.value)} placeholder="0" inputMode="decimal" disabled={launching || !!launched} />
            </label>
          </div>

          <p className="note small">
            Anyone can tokenize a public profile. This token is not created or endorsed by @{profile.handle} unless
            they launched it themselves. Trades pay a 3% tax: 2% of each trade is the creator fee for the wallet that launches it.
          </p>

          {launched ? (
            <div className="chip-row">
              <a className="btn btn-solid" href={`/agent/${launched}`}>
                View token <ArrowRight width={14} height={14} />
              </a>
              <button
                className="btn btn-ghost"
                onClick={() => {
                  setProfile(null);
                  setLaunched(null);
                  setLines([]);
                  setQuery("");
                  field.current?.focus();
                }}
              >
                Tokenize another
              </button>
              <ShareButtons token={launched} symbol={symbol} name={name} className="chip-row" />
            </div>
          ) : (
            <button className="btn btn-solid full" onClick={() => void launch()} disabled={launching || !symbolOk || !nameOk}>
              {launching ? "Launching…" : !account ? "Connect wallet" : `Launch $${symbol || "TICKER"}`}
            </button>
          )}
          {env && <p className="muted small tx-fee">{launchFeeText(env.launchFee)}</p>}
        </Corners>
      )}

      {lines.length > 0 && (
        <div className="tx-log" aria-live="polite">
          {lines.map((l, i) => (
            <div key={i} className={`tx-line ${l.tone}`}>
              <span className="accent">›</span> {l.href ? <a href={l.href}>{l.text}</a> : l.text}
            </div>
          ))}
        </div>
      )}

      {!profile && (
        <div className="tx-how">
          <div>
            <XLogo width={16} height={16} />
            <strong>1. Type a username</strong>
            <span className="muted small">Any public X account.</span>
          </div>
          <div>
            <strong>2. Check the token</strong>
            <span className="muted small">Name, ticker, picture and bio come from the profile.</span>
          </div>
          <div>
            <strong>3. Launch</strong>
            <span className="muted small">Approve in your wallet. It shows up on Explore.</span>
          </div>
        </div>
      )}

      <TopProfiles
        refresh={launches}
        onPick={(handle) => {
          if (finding || launching) return;
          setQuery(handle);
          window.scrollTo({ top: 0, behavior: "smooth" });
          void find(handle);
        }}
      />
    </section>
  );
}
