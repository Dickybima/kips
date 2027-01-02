import { useEffect, useState } from "react";
import { isAddress, type Address } from "viem";
import { KipsMark, Menu, Close, Moon, Sun, Wallet, XLogo } from "./components/Icons";

/** KIPS on X. */
export const X_URL = "https://x.com/trykips";
import { Ticker } from "./components/Ticker";
import { interceptLinks, onNavigate } from "./lib/router";
import { OFFICIAL_TOKEN } from "./lib/kips/official";
import { CopyButton } from "./components/Ui";
import { shortAddr } from "./lib/format";
import { useWallet } from "./lib/wallet";
import { Agent } from "./pages/Agent";
import { AgentPage } from "./pages/AgentPage";
import { Explore } from "./pages/Explore";
import { Features } from "./pages/Features";
import { Home } from "./pages/Home";
import { HowItWorks } from "./pages/HowItWorks";
import { Network } from "./pages/Network";
import { Privacy, Terms } from "./pages/Legal";
import { Terminal } from "./pages/Terminal";
import { Tokenize } from "./pages/Tokenize";
import { Mcp } from "./pages/Mcp";

type Page = "home" | "features" | "how-it-works" | "launch" | "tokenize" | "explore" | "terminal" | "network" | "mcp" | "privacy" | "terms";
type Route = { page: Page } | { page: "token"; token: Address };

/** Menu entries. `hidden` keeps a page out of the menu for now; its address still opens it. */
export const NAV: { page: Page; label: string; blurb: string; hidden?: boolean }[] = [
  { page: "features", label: "Features", blurb: "What KIPS handles for every agent you launch." },
  { page: "how-it-works", label: "How it works", blurb: "Four steps from an idea to a live token." },
  { page: "launch", label: "Launch", blurb: "Launch a token for your AI agent in one message." },
  { page: "tokenize", label: "Tokenize X", blurb: "Turn any X profile into a token.", hidden: true },
  { page: "explore", label: "Explore", blurb: "Every agent launched with KIPS." },
  { page: "terminal", label: "Terminal", blurb: "Buy and sell agent tokens by chat." },
  { page: "network", label: "Network", blurb: "Live X Layer stats and contracts.", hidden: true },
  { page: "mcp", label: "MCP", blurb: "Use KIPS from Claude, Cursor and other AI agents.", hidden: true },
  { page: "privacy", label: "Privacy", blurb: "What KIPS sees and keeps.", hidden: true },
  { page: "terms", label: "Terms", blurb: "The rules for using KIPS.", hidden: true },
];

/** Reads the page from a clean path: "/explore", "/agent/0x...", "/agent?name=Atlas". */
export function parseRoute(path: string): Route {
  const [, page, arg] = path.split(/[?#]/)[0].split("/");
  if (page === "agent" && arg && isAddress(arg)) return { page: "token", token: arg };
  // Old addresses for the launch page keep working.
  if (page === "agent" || page === "kips") return { page: "launch" };
  const known = NAV.find((n) => n.page === page);
  return { page: known ? known.page : "home" };
}

type Theme = "dark" | "light";
function initialTheme(): Theme {
  try {
    const t = localStorage.getItem("kips.theme");
    if (t === "light" || t === "dark") return t;
  } catch {
    // fall through to the default
  }
  return "dark";
}

export function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.pathname));
  // Filled-in links (/launch?name=...) remount their page so it reads the new values.
  const [query, setQuery] = useState(() => location.search);
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [menu, setMenu] = useState(false);
  const { account, connect } = useWallet();

  useEffect(() => {
    const onRoute = () => {
      setRoute(parseRoute(location.pathname));
      setQuery(location.search);
      setMenu(false);
      window.scrollTo(0, 0);
    };
    const stopNav = onNavigate(onRoute);
    const stopLinks = interceptLinks();
    return () => {
      stopNav();
      stopLinks();
    };
  }, []);

  // A tab title that says what each page is.
  useEffect(() => {
    const SITE_TITLE = "KIPS — Launch a token for your AI agent on X Layer";
    if (route.page === "home") document.title = SITE_TITLE;
    else if (route.page === "token") document.title = "Agent token · KIPS on X Layer";
    else {
      const n = NAV.find((x) => x.page === route.page);
      document.title = n ? `${n.label} · KIPS — ${n.blurb.replace(/\.$/, "")}` : SITE_TITLE;
    }
  }, [route]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("kips.theme", theme);
    } catch {
      // the choice just won't persist
    }
  }, [theme]);

  const active = route.page === "token" ? "explore" : route.page;
  const full = route.page === "launch" || route.page === "terminal";

  return (
    <div className={full ? "shell shell-full" : "shell"}>
      <Ticker />
      <header className="nav">
        <div className="nav-in">
          <a className="brand" href="/">
            <KipsMark />
            <span>KIPS</span>
          </a>
          <nav className={menu ? "links open" : "links"}>
            {NAV.filter((n) => !n.hidden).map((n) => (
              <a key={n.page} href={`/${n.page}`} className={active === n.page ? "on" : ""}>
                {n.label}
              </a>
            ))}
          </nav>
          <div className="nav-end">
            <button
              className="icon-btn"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            >
              {theme === "dark" ? <Sun /> : <Moon />}
            </button>
            <a className="icon-btn x-link" href={X_URL} target="_blank" rel="noopener noreferrer" aria-label="KIPS on X" title="@trykips on X">
              <XLogo />
            </a>
            <button className="btn btn-ghost wallet-btn" onClick={() => void connect()}>
              <Wallet />
              <span>{account ? shortAddr(account) : "Connect Wallet"}</span>
            </button>
            <button className="icon-btn menu-btn" onClick={() => setMenu(!menu)} aria-label="Menu" aria-expanded={menu}>
              {menu ? <Close /> : <Menu />}
            </button>
          </div>
        </div>
      </header>

      <main className={full ? "main-full" : "main"}>
        {route.page === "home" && <Home />}
        {route.page === "features" && <Features />}
        {route.page === "how-it-works" && <HowItWorks />}
        {route.page === "launch" && <Agent key={query} />}
        {route.page === "tokenize" && <Tokenize key={query} />}
        {route.page === "explore" && <Explore />}
        {route.page === "terminal" && <Terminal key={query} />}
        {route.page === "network" && <Network />}
        {route.page === "privacy" && <Privacy />}
        {route.page === "terms" && <Terms />}
        {route.page === "mcp" && <Mcp />}
        {route.page === "token" && <AgentPage key={route.token} token={route.token} />}
      </main>

      {!full && (
        <footer className="foot">
          <div className="foot-in">
            <div className="foot-top">
              <div className="foot-about">
                <a className="brand" href="/">
                  <KipsMark />
                  <span>KIPS</span>
                </a>
                <p>Launch a token for your AI agent on X Layer in one message. A fee on every trade pays the agent, and your wallet signs every transaction.</p>
                <div className="foot-credits">
                  <span>
                    <a href={X_URL} target="_blank" rel="noopener noreferrer">
                      @trykips
                    </a>{" "}
                    on X
                  </span>
                  <span>
                    Founder ·{" "}
                    <a href="https://x.com/leon_only1" target="_blank" rel="noopener noreferrer">
                      @leon_only1
                    </a>
                  </span>
                  <span>
                    Powered by{" "}
                    <a href="https://x.com/Try_Wink" target="_blank" rel="noopener noreferrer">
                      @Try_Wink
                    </a>
                  </span>
                  <a href="mailto:hello@trykips.app">hello@trykips.app</a>
                </div>
                {OFFICIAL_TOKEN && (
                  <div className="foot-ca">
                    <span className="foot-ca-label">CA · X Layer</span>
                    <div className="foot-ca-box">
                      <a href={`/agent/${OFFICIAL_TOKEN}`} className="foot-ca-addr">
                        {OFFICIAL_TOKEN}
                      </a>
                      <CopyButton value={OFFICIAL_TOKEN} label="Copy" className="foot-ca-copy" />
                    </div>
                  </div>
                )}
              </div>
              <nav className="foot-cols" aria-label="Footer">
                <div>
                  <h4>Product</h4>
                  <a href="/launch">Launch</a>
                  <a href="/explore">Explore</a>
                  <a href="/terminal">Terminal</a>
                </div>
                <div>
                  <h4>Learn</h4>
                  <a href="/features">Features</a>
                  <a href="/how-it-works">How it works</a>
                </div>
                <div>
                  <h4>Community</h4>
                  <a href={X_URL} target="_blank" rel="noopener noreferrer">X (Twitter)</a>
                </div>
                <div>
                  <h4>Legal</h4>
                  <a href="/privacy">Privacy</a>
                  <a href="/terms">Terms</a>
                </div>
              </nav>
            </div>
            <div className="foot-bottom">
              <p>
                KIPS is a non-custodial interface to the Xeno launchpad and Uniswap v4 on X Layer. Launch bold, trade smart:
                agent tokens move fast, so only put in what you are ready to risk. Nothing here is an endorsement.
              </p>
              <div className="foot-legal">
                <span>© 2026 KIPS</span>
                <a className="icon-btn" href={X_URL} target="_blank" rel="noopener noreferrer" aria-label="KIPS on X">
                  <XLogo width={16} height={16} />
                </a>
              </div>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
