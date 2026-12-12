import { Numbers, Tile } from "../components/Tile";
import report from "../data/report.json";
import { formatPercent, formatPrice, MODEL } from "../lib/fares";

const { test, choice } = report;
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const date = (text: string) => day.format(Date.parse(text));
const share = (value: number) => formatPercent(value, 1);

function goal(from: number, to: number): string {
  if (from === 0) return `below ${formatPercent(to)}`;
  if (to === 1) return `at least ${formatPercent(from)}`;
  return `${formatPercent(from)} to ${formatPercent(to)}`;
}

export function ModelPage() {
  const models = choice.map((c) => ({ ...c, test: test.models.find((t) => t.model === c.model)! }));
  const chosen = models.find((m) => m.model === MODEL)!;
  const guess = models[0]!;
  const best = models.reduce((a, b) => (b.test.typical < a.test.typical ? b : a));
  const widest = Math.max(...models.map((m) => Math.max(m.typical, m.test.typical)));
  const bar = (value: number) => (
    <span className="bar" aria-hidden="true" style={{ width: `${(value / widest) * 50}%` }} />
  );
  return (
    <>
      <div className="title">
        <h1>How good are the estimates?</h1>
      </div>
      <Numbers
        items={[
          { label: "Typical error", value: share(chosen.test.typical), detail: "half of the estimates are closer" },
          { label: "Fares inside the range", value: formatPercent(test.inside), detail: "the goal is 80%" },
          {
            label: "Less error than a fixed price",
            value: formatPercent(1 - chosen.test.typical / guess.test.typical),
            detail: "one per airline and route",
          },
          { label: "Tested on", value: "1 million", detail: "prices seen after the training" },
        ]}
      />
      <div className="tiles">
        <Tile
          wide
          title="Five models on prices they had not seen"
          note={`Compared on February to April 2026, then tested on ${date(test.from)} to ${date(test.to)}. Each time, the models knew only earlier prices.`}
        >
          <div className="scroll">
            <table aria-label="Typical error of each model">
              <thead>
                <tr>
                  <th scope="col">Model</th>
                  <th scope="col">Error when choosing</th>
                  <th scope="col">Error in the test</th>
                  <th scope="col">Average</th>
                </tr>
              </thead>
              <tbody>
                {models.map((m) => (
                  <tr key={m.model} className={m.model === MODEL ? "chosen" : undefined}>
                    <th scope="row">
                      {m.model}
                      {m.model === MODEL && " (used here)"}
                    </th>
                    <td>
                      {bar(m.typical)}
                      {share(m.typical)}
                    </td>
                    <td>
                      {bar(m.test.typical)}
                      {share(m.test.typical)}
                    </td>
                    <td>{formatPrice(m.test.average)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {best.model !== MODEL && (
            <p>
              {best.model} is a little more accurate. I use the fare steps anyway: they give a reason for every price,
              and they run in your browser.
            </p>
          )}
        </Tile>
        <Tile
          title="Book or wait?"
          note={`Tested on ${report.advice.test.flights.toLocaleString("en-GB")} later fares, against the fare a week later.`}
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Answer</th>
                <th scope="col">Higher</th>
                <th scope="col">Lower</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Book now</th>
                <td>{formatPercent(report.advice.test.book_higher)}</td>
                <td>{formatPercent(report.advice.test.book_lower)}</td>
              </tr>
              <tr>
                <th scope="row">All other fares</th>
                <td>{formatPercent(report.advice.test.else_higher)}</td>
                <td>{formatPercent(report.advice.test.else_lower)}</td>
              </tr>
            </tbody>
          </table>
          <h3>By days before departure</h3>
          <table>
            <thead>
              <tr>
                <th scope="col">Days</th>
                <th scope="col">Error</th>
                <th scope="col">In range</th>
              </tr>
            </thead>
            <tbody>
              {test.days.map((d) => (
                <tr key={d.days}>
                  <th scope="row">{d.days}</th>
                  <td>{share(d.off)}</td>
                  <td>{formatPercent(d.inside)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Tile>
        <Tile wide title="Goals" note="Set before the final test.">
          <table>
            <thead>
              <tr>
                <th scope="col">Measure</th>
                <th scope="col">Goal</th>
                <th scope="col">Result</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {report.goals.map((g) => (
                <tr key={g.name}>
                  <th scope="row">{g.name}</th>
                  <td>{goal(g.from, g.to)}</td>
                  <td>{share(g.result)}</td>
                  <td className={g.met ? "met" : "missed"}>{g.met ? "Met" : "Missed"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Tile>
        <Tile title="By airline">
          <div className="scroll tall" tabIndex={0} role="group" aria-label="Error by airline, scrollable">
            <table>
              <thead>
                <tr>
                  <th scope="col">Airline</th>
                  <th scope="col">Error</th>
                  <th scope="col">In range</th>
                </tr>
              </thead>
              <tbody>
                {test.airlines.map((a) => (
                  <tr key={a.airline}>
                    <th scope="row">{a.airline}</th>
                    <td>{share(a.off)}</td>
                    <td>{formatPercent(a.inside)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tile>
        <Tile full title="What to keep in mind">
          <ul>
            <li>The prices end in October 2026. Estimates for later flights assume that fares keep their pattern.</li>
            <li>The data has only one Christmas season, so a special year cannot be told apart from a usual one.</li>
            <li>
              The model knows national holidays, but not school holidays, events, or how full a flight is. That is why
              the ranges are wide.
            </li>
            <li>
              Prices were collected almost daily until October 2025, about every four days until April 2026, and on only
              16 days after that.
            </li>
            <li>Earlier versions of the model were tested on the same period, so the test is not fully independent.</li>
            <li>The published model also learned from the prices of the test, after the test was done.</li>
          </ul>
        </Tile>
      </div>
    </>
  );
}
