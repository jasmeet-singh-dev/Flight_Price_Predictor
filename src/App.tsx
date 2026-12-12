import { useEffect, useSyncExternalStore } from "react";

import { ThemeSwitch } from "./components/ThemeSwitch";
import report from "./data/report.json";
import { CODE } from "./lib/links";
import { DashboardPage } from "./pages/DashboardPage";
import { MarketPage } from "./pages/MarketPage";
import { ModelPage } from "./pages/ModelPage";
import { WelcomePage } from "./pages/WelcomePage";

const PAGES = {
  "#/dashboard": { title: "Dashboard", page: DashboardPage },
  "#/market": { title: "When to book", page: MarketPage },
  "#/model": { title: "Model", page: ModelPage },
};

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** The page is kept in the URL hash, so a static host needs no rewrite rules. */
export function App() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const here = hash in PAGES ? PAGES[hash as keyof typeof PAGES] : null;
  const Page = here?.page ?? WelcomePage;

  useEffect(() => {
    document.title = here ? `${here.title} · Flight Price Predictor` : "Flight Price Predictor";
    window.scrollTo(0, 0);
  }, [here]);

  return (
    <>
      <header>
        <a className="name" href="#/">Flight Price Predictor</a>
        <nav aria-label="Main">
          {Object.entries(PAGES).map(([address, { title }]) => <a key={address} href={address} aria-current={address === hash ? "page" : undefined}>{title}</a>)}
        </nav>
        <ThemeSwitch />
      </header>
      <main><Page /></main>
      <footer>
        <p>
          Fares from <a href={report.source}>Historical Flight Prices</a> by Daniil Chuhai (Apache 2.0), collected from Google Flights between
          May 2025 and October 2026. These are estimates, not offers. This project is not connected to Google or any airline.
        </p>
        <p><a href={CODE}>Code on GitHub</a></p>
      </footer>
    </>
  );
}
