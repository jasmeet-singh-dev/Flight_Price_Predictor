import { useState } from "react";

import { Columns } from "../components/Columns";
import { LineChart } from "../components/LineChart";
import { Numbers, Tile } from "../components/Tile";
import report from "../data/report.json";
import {
  CHANGES,
  formatChange,
  formatPercent,
  MONTHS,
  SHORT_TIMES,
  SHORT_WEEKDAYS,
  TIMES,
  WEEKDAYS,
} from "../lib/fares";
import { CODE } from "../lib/links";

const { findings } = report;
const curves = findings.curves as Record<string, number[]>;
const waiting = findings.waiting as unknown as Record<string, [number, number, number][]>;
const changes = (ratios: number[]) => ratios.map((r) => r - 1);
const lowest = (values: number[]) => values.indexOf(Math.min(...values));
const highest = (values: number[]) => values.indexOf(Math.max(...values));
// The same for all four charts, so that their columns can be compared.
const SCALE = 0.13;

const WINDOWS = Object.keys(findings.lowest);
const HOLIDAY_PARTS = ["Before", "Holiday", "After"];
const STABILITY = Object.entries(CHANGES)
  .map(([name, s]) => [name === "All" ? "All airlines" : name, s] as const)
  .sort(([, a], [, b]) => a.changed - b.changed);

export function MarketPage() {
  const [airline, setAirline] = useState("Ryanair");
  const { weekday, search, month, time } = findings;
  const twoWeeks = waiting.All!.find(([days]) => days === 14)!;
  const rows = waiting[airline]!;
  return (
    <>
      <div className="title">
        <h1>When to book, and when to fly</h1>
        <label>
          Airline{" "}
          <select value={airline} onChange={(e) => setAirline(e.target.value)}>
            {Object.keys(curves)
              .filter((name) => name !== "All")
              .map((name) => (
                <option key={name}>{name}</option>
              ))}
          </select>
        </label>
      </div>
      <Numbers
        items={[
          {
            label: "The day before departure",
            value: `${curves.All![0]!.toFixed(1)}×`,
            detail: "the fare of one month before",
          },
          {
            label: "Waiting from day 14 to day 7",
            value: formatPercent(twoWeeks[2]),
            detail: `got dearer, ${formatPercent(twoWeeks[1])} cheaper`,
          },
          {
            label: `${WEEKDAYS[lowest(weekday)]} instead of ${WEEKDAYS[highest(weekday)]}`,
            value: formatChange(Math.min(...weekday) / Math.max(...weekday) - 1),
            detail: "for the day of the flight",
          },
          {
            label: "2026 against 2025",
            value: formatChange(findings.year.ratio - 1),
            detail: "same routes, July to October",
          },
        ]}
      />
      <div className="tiles halves">
        <Tile
          title="Fares climb in the last weeks"
          note="Each flight compared with its own price 31 days before departure."
        >
          <LineChart
            lines={[
              { name: "All airlines", values: curves.All! },
              { name: airline, values: curves[airline]! },
            ]}
            format={(v) => `${v.toFixed(1)}×`}
            label={`Line chart: on the day before departure, fares are ${curves.All![0]!.toFixed(1)} times as high for all airlines and ${curves[airline]![0]!.toFixed(1)} times for ${airline}.`}
          />
        </Tile>
        <Tile
          title={`Waiting a week with ${airline}`}
          note="Share of flights with a fare more than 5% lower or higher a week later."
        >
          <LineChart
            zero
            days={rows.map((r) => r[0])}
            lines={[
              { name: "Lower", values: rows.map((r) => r[1]) },
              { name: "Higher", values: rows.map((r) => r[2]) },
            ]}
            format={formatPercent}
            label={`Line chart: ${rows[0]![0]} days before departure, ${formatPercent(rows[0]![1])} of fares were lower a week later and ${formatPercent(rows[0]![2])} were higher.`}
          />
        </Tile>
      </div>
      <div className="tiles quarters">
        <Tile title="Day of the flight">
          <Columns
            names={WEEKDAYS}
            short={SHORT_WEEKDAYS}
            values={changes(weekday)}
            format={formatChange}
            scale={SCALE}
            label="Change by weekday of the flight"
          />
        </Tile>
        <Tile title="Day of booking">
          <Columns
            names={WEEKDAYS}
            short={SHORT_WEEKDAYS}
            values={changes(search)}
            format={formatChange}
            scale={SCALE}
            label="Change by weekday of booking"
          />
        </Tile>
        <Tile title="Month of the flight">
          <Columns
            names={MONTHS}
            short={MONTHS.map((m) => m[0]!)}
            values={changes(month)}
            format={formatChange}
            scale={SCALE}
            label="Change by month"
          />
        </Tile>
        <Tile title="Time of departure">
          <Columns
            names={TIMES}
            short={SHORT_TIMES}
            values={changes(time)}
            format={formatChange}
            scale={SCALE}
            label="Change by time of departure"
          />
        </Tile>
      </div>
      <div className="tiles">
        <Tile
          title="When the lowest price appeared"
          note="Share of flights, by days before departure. The lowest price can last, so the parts add up to more than 100%."
        >
          <Columns
            names={WINDOWS.map((w) => `${w} days`)}
            short={WINDOWS.map((w) => w.replace(" to ", "–"))}
            values={Object.values(findings.lowest)}
            format={formatPercent}
            label="Flights with their lowest price"
          />
        </Tile>
        <Tile title="National holidays" note="Change of the fare when there is a holiday in the country of departure.">
          <Columns
            names={HOLIDAY_PARTS}
            short={HOLIDAY_PARTS}
            values={changes(findings.holidays)}
            format={formatChange}
            scale={SCALE}
            label="Change around a holiday"
          />
        </Tile>
        <Tile
          title="Price stability"
          note="How often a price changed between two checks, and the highest price of a flight divided by its lowest."
        >
          <div className="scroll tall" tabIndex={0} role="group" aria-label="Price stability by airline, scrollable">
            <table>
              <thead>
                <tr>
                  <th scope="col">Airline</th>
                  <th scope="col">Changed</th>
                  <th scope="col">High / low</th>
                </tr>
              </thead>
              <tbody>
                {STABILITY.map(([name, s]) => (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    <td>{formatPercent(s.changed)}</td>
                    <td>{s.spread.toFixed(1)}×</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tile>
      </div>
      <p className="muted">
        The small charts show all airlines, compared with the usual fare of the same airline, route and number of days
        ahead. Sold-out flights have no later fare, so waiting is a little worse than it looks. The{" "}
        <a href={`${CODE}/blob/main/analysis/flight_fares.ipynb`}>notebook</a> explains each number.
      </p>
    </>
  );
}
