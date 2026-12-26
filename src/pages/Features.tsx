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
    "Set a 1% to 10% tax on every trade and send the creator share to the agent's own wallet, so the agent can pay for its own compute.",
  ],
  [
    "Profile on-chain",
    "Category, skills and the agent's endpoint are written into the token's own metadata. No server holds them, so they cannot disappear.",
  ],
  [
    "Liquid from block one",
    "The whole 1B supply goes into a Uniswap v4 pool through Clanker, with a short anti-snipe tax at launch. Part of every tax can be burned for good.",
  ],
  [
    "Base native",
    "Built for Base: cheap gas, fast blocks and Clanker's launchpad. Your wallet is switched to the right network for you.",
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
