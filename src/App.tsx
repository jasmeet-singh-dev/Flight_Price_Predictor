import { useEffect, useSyncExternalStore } from "react";

import { Footer } from "./components/Footer";
import { LinkIcon } from "./components/LinkIcon";
import { Logo } from "./components/Logo";
import { ThemeSwitch } from "./components/ThemeSwitch";
import { DashboardPage } from "./pages/DashboardPage";
import { MarketPage } from "./pages/MarketPage";
import { ModelPage } from "./pages/ModelPage";
import { WelcomePage } from "./pages/WelcomePage";

const PAGES = {
  "#/dashboard": { title: "Dashboard", icon: "dashboard", page: DashboardPage },
  "#/market": { title: "When to book", icon: "calendar", page: MarketPage },
  "#/model": { title: "Model", icon: "model", page: ModelPage },
} as const;
const LINKS = Object.entries(PAGES).map(([address, { title, icon }]) => ({ address, title, icon }));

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
        <a className="name" href="#/">
          <Logo />
          Flight Price Predictor
        </a>
        <nav aria-label="Main">
          {LINKS.map(({ address, title, icon }) => (
            <a key={address} href={address} className="with-icon" aria-current={address === hash ? "page" : undefined}>
              <LinkIcon kind={icon} />
              {title}
            </a>
          ))}
        </nav>
        <ThemeSwitch />
      </header>
      <main>
        <Page />
      </main>
      <Footer pages={LINKS} />
    </>
  );
}
