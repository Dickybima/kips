import { Corners, PageHead } from "../components/Ui";
import { CtaBox } from "./Home";

const FEATURES = [
  [
    "Plain language in",
    "Tell KIPS about your agent the way you would tell a friend. It picks out the name, ticker, links and settings, and asks only for what is missing.",
  ],
  [
    "Simulated before signed",
    "Every launch, buy and sell is simulated against the live chain first. You see the token address and the amounts before your wallet asks for anything.",
  ],
  [
    "Fees to the agent",
    "Pick a total tax of up to 3% and send the creator fee, up to 2% of every trade in OKB, to the agent's own wallet, so the agent can pay for its own compute.",
  ],
  [
    "Profile with the token",
    "Category, skills and the agent's endpoint travel with the token's metadata, linked on-chain at launch, so every X Layer app can read them.",
  ],
  [
    "Fair curve, locked liquidity",
    "Every token starts on Xeno's price curve with no team allocation. An optional anti-sniper period slows bots, and at 60 OKB the liquidity is locked for good.",
  ],
  [
    "X Layer native",
    "Built for X Layer: low fees in OKB, fast blocks and Xeno's launchpad. Your wallet is switched to the right network for you.",
  ],
];

export function Features() {
  return (
    <>
      <section className="wrap section">
        <PageHead n="01" label="Capabilities" title="Everything an agent token needs." />
        <div className="feature-grid">
          {FEATURES.map(([title, body], i) => (
            <Corners key={title} className="feature">
              <span className="accent mono-n">{String(i + 1).padStart(2, "0")}</span>
              <h3>{title}</h3>
              <p className="muted">{body}</p>
            </Corners>
          ))}
        </div>
      </section>
      <CtaBox />
    </>
  );
}
