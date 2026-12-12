import { LinkIcon } from "../components/LinkIcon";
import { RouteMap } from "../components/RouteMap";
import { Numbers } from "../components/Tile";
import report from "../data/report.json";
import { formatChange, formatPercent, MODEL } from "../lib/fares";

const { findings, test } = report;
const error = test.models.find((m) => m.model === MODEL)!.typical;

export function WelcomePage() {
  return (
    <section aria-labelledby="welcome">
      <div className="hero">
        <div>
          <h1 id="welcome">When should you book your flight?</h1>
          <p className="lead">
            Likely fares for {report.offered} direct routes in Europe and the United States, and what usually happens if
            you wait. Learned from {(report.prices / 1e6).toFixed(1)} million price checks.
          </p>
          <p className="actions">
            <a className="button primary with-icon" href="#/dashboard">
              <LinkIcon kind="dashboard" />
              Open the dashboard
            </a>
            <a className="button with-icon" href="#/market">
              <LinkIcon kind="calendar" />
              See when to book
            </a>
          </p>
        </div>
        <RouteMap />
      </div>
      <Numbers
        items={[
          {
            label: "The day before departure",
            value: `${findings.curves.All[0]!.toFixed(1)}×`,
            detail: "the fare of one month before",
          },
          {
            label: "Wednesday instead of Sunday",
            value: formatChange(findings.weekday[2]! / findings.weekday[6]! - 1),
            detail: "for the day of the flight",
          },
          {
            label: "Booking on another weekday",
            value: formatPercent(Math.max(...findings.search) / Math.min(...findings.search) - 1),
            detail: "at most, so it hardly matters",
          },
          { label: "Typical error", value: formatPercent(error), detail: "on later prices" },
        ]}
      />
    </section>
  );
}
