import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Intro } from "./components/Intro";
import { WalletProvider } from "./lib/wallet";
import { upgradeHashUrl } from "./lib/router";
import "./styles.css";

// Old #/ links keep working: they become the matching clean path before the first render.
upgradeHashUrl(location, (url) => history.replaceState(null, "", url));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WalletProvider>
      <App />
      <Intro />
    </WalletProvider>
  </StrictMode>,
);
