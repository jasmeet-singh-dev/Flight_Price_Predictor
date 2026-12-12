import { useEffect, useState } from "react";

import { Columns } from "../components/Columns";
import { LineChart } from "../components/LineChart";
import { Numbers, Tile } from "../components/Tile";
import {
  addDays,
  type Advice,
  adviseOn,
  airportName,
  bookingCurve,
  CHECKS,
  estimate,
  flies,
  formatChange,
  formatPercent,
  formatPrice,
  holidayPart,
  LAST_CHECK,
  type Loaded,
  loadFares,
  MONTHS,
  nearestCheck,
  ORIGINS,
  type Service,
  SHORT_TIMES,
  SHORT_WEEKDAYS,
  TIMES,
  todayHere,
  type Trip,
  tripOn,
  WEEKDAYS,
} from "../lib/fares";
import { fareAt, keyNumbers } from "../lib/keyNumbers";

/** A price this far from the usual fare counts as low or high. */
const CLEARLY = 0.15;
const byName = (codes: string[]) => [...codes].sort((a, b) => airportName(a).localeCompare(airportName(b)));
const option = (code: string) => (
  <option key={code} value={code}>
    {airportName(code)} ({code})
  </option>
);

export function DashboardPage() {
  const [today] = useState(todayHere);
  const [from, setFrom] = useState("FRA");
  const [to, setTo] = useState("LHR");
  const [date, setDate] = useState(() => addDays(today, 30));
  const [time, setTime] = useState<number | null>(null);
  const [seen, setSeen] = useState("");
  const [chosen, setChosen] = useState("");
  const [answer, setAnswer] = useState<{ from: string; loaded?: Loaded; failed?: boolean }>({ from: "" });
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let current = true;
    loadFares(from).then(
      (loaded) => current && setAnswer({ from, loaded }),
      () => current && setAnswer({ from, failed: true }),
    );
    return () => {
      current = false;
    };
  }, [from, tries]);

  const changeOrigin = (origin: string) => {
    setFrom(origin);
    if (!ORIGINS[origin]!.includes(to)) setTo(byName(ORIGINS[origin]!)[0]!);
  };

  const loaded = answer.from === from ? answer.loaded : undefined;
  const trip = date >= addDays(today, 1) ? tripOn(date, today, time) : null;

  return (
    <>
      <h1 className="visually-hidden">Fare dashboard</h1>
      <form className="filters" aria-label="Flight" onSubmit={(e) => e.preventDefault()}>
        <label>
          From
          <select value={from} onChange={(e) => changeOrigin(e.target.value)}>
            {byName(Object.keys(ORIGINS)).map(option)}
          </select>
        </label>
        <label>
          To
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            {byName(ORIGINS[from]!).map(option)}
          </select>
        </label>
        <label>
          Departure date
          <input type="date" value={date} min={addDays(today, 1)} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          Departure time
          <select value={time ?? ""} onChange={(e) => setTime(e.target.value === "" ? null : Number(e.target.value))}>
            <option value="">Any time</option>
            {TIMES.map((t, i) => (
              <option key={t} value={i}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label>
          Price you see today, €{" "}
          <input
            type="number"
            inputMode="decimal"
            min="1"
            placeholder="Optional"
            value={seen}
            onChange={(e) => setSeen(e.target.value)}
          />
        </label>
      </form>
      {answer.from === from && answer.failed ? (
        <p role="alert">
          The fares from {airportName(from)} did not load.{" "}
          <button type="button" onClick={() => setTries(tries + 1)}>
            Try again
          </button>
        </p>
      ) : !trip ? (
        <p role="alert">Choose a date from tomorrow on.</p>
      ) : !loaded ? (
        <p role="status">Loading fares…</p>
      ) : (
        <Answer
          services={loaded.fares[to] ?? {}}
          trip={{
            ...trip,
            holidayHere: holidayPart(loaded.holidays, from, date),
            holidayThere: holidayPart(loaded.holidays, to, date),
          }}
          today={today}
          seen={Number(seen) > 0 ? Number(seen) : null}
          chosen={chosen}
          onChoose={setChosen}
        />
      )}
    </>
  );
}

interface AnswerProps {
  services: Record<string, Service>;
  trip: Trip;
  today: string;
  seen: number | null;
  chosen: string;
  onChoose: (airline: string) => void;
}

function Answer({ services, trip, today, seen, chosen, onChoose }: AnswerProps) {
  const offers = Object.entries(services)
    .filter(([, service]) => flies(service, trip))
    .map(([airline, service]) => ({ airline, service, ...estimate(service, trip) }))
    .sort((a, b) => a.price - b.price);
  const others = Object.keys(services).filter((airline) => !offers.some((o) => o.airline === airline));
  const open = offers.find((o) => o.airline === chosen) ?? offers[0];
  if (!open) {
    const hours = trip.time === null ? "" : ` between ${TIMES[trip.time]!.replace("–", " and ")}`;
    return (
      <p role="status">
        In the data, no airline flew this route directly on a {WEEKDAYS[trip.weekday]}
        {hours}. Try another day or time.
      </p>
    );
  }
  const { airline, service } = open;
  const curve = bookingCurve(service, trip);
  const last = curve[0]!.price;
  const advice = seen === null ? null : adviseOn(airline, seen, open.price, trip.daysAhead);
  const low = Math.min(...offers.map((o) => o.low));
  const high = Math.max(...offers.map((o) => o.high));
  const x = (v: number) => ((v - low) / (high - low)) * 100;

  return (
    <>
      {seen !== null && (
        <Verdict airline={airline} seen={seen} usual={open.price} last={last} advice={advice} cheapest={offers[0]!} />
      )}
      <Numbers items={keyNumbers(open, offers, curve, trip, today, advice)} />
      <div className="tiles">
        <Tile
          title="Airlines"
          note={`${trip.daysAhead} ${trip.daysAhead === 1 ? "day" : "days"} until departure, on a ${WEEKDAYS[trip.weekday]}. The range holds about 8 of 10 fares.`}
        >
          <ul className="airlines">
            {offers.map((o) => (
              <li key={o.airline}>
                <button type="button" aria-pressed={o.airline === airline} onClick={() => onChoose(o.airline)}>
                  <span>{o.airline}</span>
                  <strong>{formatPrice(o.price)}</strong>
                  <span className="range" aria-hidden="true">
                    <span style={{ left: `${x(o.low)}%`, right: `${100 - x(o.high)}%` }} />
                    <i style={{ left: `${x(o.price)}%` }} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {others.length > 0 && <p className="muted">Not on this day and time: {others.join(", ")}.</p>}
        </Tile>
        <Tile
          wide
          title="If you wait"
          note={
            trip.daysAhead > LAST_CHECK
              ? `The data starts ${LAST_CHECK} days before departure, so today's estimate is the one for that day.`
              : "The likely fare of this flight on every day until departure."
          }
        >
          <LineChart
            lines={[{ name: airline, values: curve.map((c) => c.price) }]}
            format={formatPrice}
            marker={{
              days: CHECKS[nearestCheck(trip.daysAhead)]!,
              text: trip.daysAhead > LAST_CHECK ? `${LAST_CHECK} days` : "Today",
            }}
            label={`Line chart: typical fare from ${formatPrice(curve.at(-1)!.price)}, ${LAST_CHECK} days before departure, to ${formatPrice(last)} on the day before.`}
          />
        </Tile>
        <Tile title="Other weekdays">
          <Columns
            names={WEEKDAYS}
            short={SHORT_WEEKDAYS}
            values={WEEKDAYS.map((_, weekday) => fareAt(service, trip, { weekday }))}
            chosen={trip.weekday}
            format={formatPrice}
            label="Fare by weekday"
          />
        </Tile>
        <Tile title="Other times">
          <Columns
            names={TIMES}
            short={SHORT_TIMES}
            values={TIMES.map((_, time) => fareAt(service, trip, { time }))}
            chosen={trip.time ?? undefined}
            format={formatPrice}
            label="Fare by time of departure"
          />
        </Tile>
        <Tile title="Why this price" note={`Learned from ${service.flights.toLocaleString("en-GB")} flights.`}>
          <table>
            <tbody>
              {open.steps.map((s) => (
                <tr key={s.name}>
                  <th scope="row">{s.name}</th>
                  <td>{s.percent !== null && formatChange(s.percent)}</td>
                  <td>{formatPrice(s.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Tile>
      </div>
      <p className="muted">
        Month of the flight: {MONTHS[trip.month]}. One adult, economy, one way, direct, without bags.
      </p>
    </>
  );
}

interface VerdictProps {
  airline: string;
  seen: number;
  usual: number;
  last: number;
  advice: Advice | null;
  cheapest: { airline: string; price: number };
}

function Verdict({ airline, seen, usual, last, advice, cheapest }: VerdictProps) {
  const difference = seen / usual - 1;
  const high = difference > CLEARLY;
  const rating = high ? "High price" : difference < -CLEARLY ? "Low price" : "Typical price";
  const action =
    advice?.book || (!advice && !high) ? "book now" : high ? "compare before you book" : "book when it suits you";
  const place =
    Math.abs(difference) < 0.05
      ? "about"
      : `${formatPercent(Math.abs(difference))} ${difference < 0 ? "below" : "above"}`;
  const outlook = advice
    ? `Such fares rose within a week ${formatPercent(advice.dearer)} of the time and fell ${formatPercent(advice.cheaper)} of the time.`
    : `On the day before departure, the usual fare is ${formatPrice(last)}.`;
  return (
    <div className="verdict" role="status">
      <strong>
        {rating}: {action}
      </strong>
      <p>
        {formatPrice(seen)} is {place} the usual fare of {airline} today. {outlook}
        {high &&
          cheapest.airline !== airline &&
          cheapest.price < seen &&
          ` ${cheapest.airline} usually costs ${formatPrice(cheapest.price)}.`}
      </p>
    </div>
  );
}
