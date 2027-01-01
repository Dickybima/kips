import type { ReactNode } from "react";
import { PageHead } from "../components/Ui";

const UPDATED = "January 1, 2027";
const X_HANDLE = "@trykips";
const X_LINK = "https://x.com/trykips";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="legal-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const Contact = () => (
  <p>
    Questions? Send a direct message to{" "}
    <a href={X_LINK} target="_blank" rel="noopener noreferrer">
      {X_HANDLE}
    </a>{" "}
    on X.
  </p>
);

export function Privacy() {
  return (
    <section className="wrap section legal">
      <PageHead n="§" label="Legal" title="Privacy Policy">
        What KIPS sees, what it keeps, and who else is involved. Last updated {UPDATED}.
      </PageHead>

      <Section title="The short version">
        <ul>
          <li>KIPS has no accounts, no sign-up and no email list.</li>
          <li>We never see or hold your private keys or seed phrase. Your wallet signs every transaction.</li>
          <li>We do not run analytics or advertising trackers, and we do not sell data.</li>
          <li>Anything you put on-chain (token name, ticker, description, links, logo link, your wallet address) is public and permanent. That is how blockchains work, not something KIPS controls.</li>
        </ul>
      </Section>

      <Section title="Your wallet">
        <p>
          When you connect a wallet, your browser shares your public wallet address with this website so it can show
          balances, build transactions and ask your wallet to sign them. Your address is used in your browser and is not
          stored on KIPS servers. Transactions you approve are sent to X Layer and become public on the blockchain.
        </p>
      </Section>

      <Section title="Logos and token details you launch">
        <p>
          A logo you upload on the Launch page is resized and stored with Vercel Blob so it can be shown as your token's
          image. When you launch, the token's details (name, ticker, description, logo link, social links and agent
          profile) are also stored there as a public file whose link is written on-chain by the launch, where it cannot
          be removed. KIPS keeps a public list of the tokens launched through it, with their contract and creator
          addresses. Only upload images and details you have the right to use, and never anything private.
        </p>
      </Section>

      <Section title="Stored in your browser">
        <p>We keep a few small settings in your browser's own storage. They never leave your device:</p>
        <ul>
          <li>your light or dark theme choice;</li>
          <li>which wallet you connected last, so it can reconnect;</li>
          <li>whether you have already seen the intro animation in this tab.</li>
        </ul>
        <p>You can clear them at any time through your browser's settings.</p>
      </Section>

      <Section title="Services that help run KIPS">
        <p>
          Some requests go to other companies to make the site work. Each of them receives your IP address and the
          request itself, and handles it under its own privacy policy:
        </p>
        <ul>
          <li>
            <b>Vercel</b> hosts the website and its server functions, and keeps standard request logs (such as IP
            address, time and page) for security and operations.
          </li>
          <li>
            <b>X Layer RPC</b> (rpc.xlayer.tech, run for OKX's X Layer), or another X Layer RPC provider, answers
            blockchain reads and receives the transactions you sign, including your wallet address.
          </li>
          <li>
            <b>Google Fonts</b> serves the site's typeface.
          </li>
          <li>
            <b>IPFS gateways</b> (such as ipfs.io) may be used to load token logos stored on IPFS.
          </li>
          <li>
            <b>FxTwitter</b> provides public X profile data (name, picture, bio, followers) when an X username is looked
            up.
          </li>
          <li>
            <b>Your wallet app</b> (MetaMask, Coinbase Wallet, Rabby and others) has its own privacy policy.
          </li>
        </ul>
      </Section>

      <Section title="Public X profiles">
        <p>
          Where KIPS shows X profiles, it shows only information the account has made public on X. Showing a profile does
          not mean that person endorses KIPS or any token.
        </p>
      </Section>

      <Section title="Children">
        <p>KIPS is not meant for anyone under 18, and we do not knowingly collect information from children.</p>
      </Section>

      <Section title="Changes">
        <p>
          If we change how KIPS handles information, we will update this page and the date at the top. Using KIPS after
          a change means you accept the updated policy.
        </p>
      </Section>

      <Section title="Contact">
        <Contact />
      </Section>
    </section>
  );
}

export function Terms() {
  return (
    <section className="wrap section legal">
      <PageHead n="§" label="Legal" title="Terms of Use">
        The rules for using KIPS. Please read them before you launch or trade. Last updated {UPDATED}.
      </PageHead>

      <Section title="1. What KIPS is">
        <p>
          KIPS is a website that helps you launch and trade tokens on the X Layer blockchain. It builds transactions for
          the Xeno launchpad and Uniswap v4 pools, which are independent, third-party smart contracts. KIPS is
          non-custodial: it never holds your funds or your keys, and nothing happens until you approve it in your own
          wallet. Transactions on a blockchain are final and cannot be reversed by KIPS or anyone else.
        </p>
      </Section>

      <Section title="2. Who can use KIPS">
        <p>
          You must be at least 18 years old and allowed to use crypto-asset services where you live. You may not use KIPS
          if you are subject to sanctions, or from a place where launching or trading tokens is prohibited. You are
          responsible for following the laws that apply to you, including tax rules.
        </p>
      </Section>

      <Section title="3. Risks you accept">
        <ul>
          <li>Agent tokens are highly speculative. Prices can move fast and you can lose everything you put in.</li>
          <li>Anyone can launch a token. A token's name, logo or description does not prove who made it or that it is legitimate.</li>
          <li>Smart contracts, wallets, RPC providers and blockchains can fail, be attacked or behave unexpectedly.</li>
          <li>Network fees (gas), trading taxes and slippage apply, and quotes shown before you sign are estimates.</li>
          <li>Nothing on KIPS is financial, investment, legal or tax advice, and nothing here recommends any token.</li>
        </ul>
      </Section>

      <Section title="4. Fees">
        <p>
          KIPS does not charge a launch fee; you pay the X Layer network fee (gas) in OKB. Each token's total tax (0.3% to
          3%) is chosen by its creator at launch, never changes, and is applied by Xeno's contracts on every buy and
          sell. Part of it goes to Xeno under its own rules, and the rest, the creator fee, goes to the wallet the creator
          chose. The tax and the creator fee are shown on each token's page.
        </p>
      </Section>

      <Section title="5. Tokens you launch">
        <p>When you launch a token, you are the creator and you are responsible for it. You confirm that:</p>
        <ul>
          <li>you have the right to use its name, ticker, description, logo and links;</li>
          <li>it does not pretend to be a person, company, project or brand you do not represent;</li>
          <li>it is not a scam, a security offering you are not allowed to make, or misleading in any way;</li>
          <li>nothing you upload or write is illegal, hateful, sexual content involving minors, or infringes anyone's rights.</li>
        </ul>
        <p>
          Token details are written to the blockchain and cannot be edited or deleted there. KIPS may stop showing any
          token, logo or profile on this website at its own discretion, for example in response to a rights complaint.
        </p>
      </Section>

      <Section title="6. Things you must not do">
        <ul>
          <li>break the law or help anyone else break it, including money laundering or sanctions evasion;</li>
          <li>manipulate markets, for example with wash trading or coordinated pump-and-dump schemes;</li>
          <li>attack, overload, scrape at scale or try to break into KIPS or the services it relies on;</li>
          <li>use KIPS to harass, impersonate or deceive other people.</li>
        </ul>
      </Section>

      <Section title="7. Third-party services">
        <p>
          KIPS relies on services it does not control, including X Layer, Xeno, Uniswap, wallet apps, RPC providers, IPFS
          and X profile data. Your use of them is governed by their own terms, and KIPS is not responsible for their
          availability, accuracy or conduct.
        </p>
      </Section>

      <Section title="8. No warranty">
        <p>
          KIPS is provided "as is" and "as available", without warranties of any kind. We do not promise that the site
          will be uninterrupted, error-free or secure, or that any information shown, such as prices, market caps, burn
          totals or follower counts, is complete or accurate.
        </p>
      </Section>

      <Section title="9. Limitation of liability">
        <p>
          To the fullest extent the law allows, KIPS and the people behind it are not liable for any loss of funds,
          tokens, profits or data, or for any indirect or consequential damages, arising from your use of KIPS, the
          blockchain, third-party services or any token. You agree to cover any claims made against KIPS because of
          tokens you launch or rules you break.
        </p>
      </Section>

      <Section title="10. Changes">
        <p>
          We may update these terms or change, pause or stop the website at any time. We will update this page and the
          date at the top when the terms change. Using KIPS after a change means you accept the updated terms.
        </p>
      </Section>

      <Section title="11. Contact">
        <Contact />
      </Section>
    </section>
  );
}
