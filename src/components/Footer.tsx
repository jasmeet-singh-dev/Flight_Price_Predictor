import report from "../data/report.json";
import { CODE } from "../lib/links";
import { LinkIcon, type LinkKind } from "./LinkIcon";
import { Logo } from "./Logo";

export function Footer({ pages }: { pages: { address: string; title: string; icon: LinkKind }[] }) {
  return (
    <footer>
      <div className="footer-columns">
        <div>
          <a className="name" href="#/">
            <Logo />
            Flight Price Predictor
          </a>
          <p>Likely fares for direct flights in Europe and the United States, and what usually happens if you wait.</p>
        </div>
        <nav aria-labelledby="footer-pages">
          <h2 id="footer-pages">Pages</h2>
          <ul>
            {pages.map(({ address, title, icon }) => (
              <li key={address}>
                <a className="with-icon" href={address}>
                  <LinkIcon kind={icon} />
                  {title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div>
          <h2>Data</h2>
          <ul>
            <li>
              <a className="with-icon" href={report.source}>
                <LinkIcon kind="data" />
                Historical Flight Prices
              </a>
            </li>
            <li>by Daniil Chuhai, Apache 2.0</li>
            <li>May 2025 to October 2026</li>
          </ul>
        </div>
        <div>
          <h2>Project</h2>
          <ul>
            <li>
              <a className="with-icon" href={CODE}>
                <LinkIcon kind="github" />
                Code on GitHub
              </a>
            </li>
            <li>
              <a className="with-icon" href={`${CODE}/blob/main/analysis/flight_fares.ipynb`}>
                <LinkIcon kind="jupyter" />
                Analysis notebook
              </a>
            </li>
          </ul>
        </div>
      </div>
      <p className="footer-note">
        These are estimates, not offers. The fares were collected from Google Flights. This project is not connected to
        Google or any airline.
      </p>
    </footer>
  );
}
