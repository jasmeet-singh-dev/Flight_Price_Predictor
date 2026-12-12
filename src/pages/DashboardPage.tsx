import { useEffect, useState } from "react";

import { Columns } from "../components/Columns";
import { LineChart } from "../components/LineChart";
import { Numbers, Tile } from "../components/Tile";
import report from "../data/report.json";
import {
  addDays, adviseOn, afterWaiting, airportName, bookingCurve, CHECKS, estimate, type Fares, flies, formatChange, formatPercent, formatPrice, LAST_CHECK, loadFares, MONTHS,
  nearestCheck, type Service, SHORT_TIMES, TIMES, todayHere, type Trip, tripOn, WEEKDAYS,
} from "../lib/fares";

const ORIGINS = report.origins as Record<string, string[]>;
const byName = (codes: string[]) => [...codes].sort((a, b) => airportName(a).localeCompare(airportName(b)));
const option = (code: string) => <option key={code} value={code}>{airportName(code)} ({code})</option>;

export function DashboardPage() {
  const [today] = useState(todayHere);
  const [from, setFrom] = useState("FRA");
  const [to, setTo] = useState("LHR");
  const [date, setDate] = useState(() => addDays(today, 30));
  const [time, setTime] = useState<number | null>(null);
  const [seen, setSeen] = useState("");
  const [chosen, setChosen] = useState("");
  const [answer, setAnswer] = useState<{ from: string; fares?: Fares; failed?: boolean }>({ from: "" });
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let current = true;
    loadFares(from).then(
      (fares) => current && setAnswer({ from, fares }),
      () => current && setAnswer({ from, failed: true }),
    );
    return () => { current = false; };
  }, [from, tries]);

  const changeOrigin = (origin: string) => {
    setFrom(origin);
    if (!ORIGINS[origin]!.includes(to)) setTo(byName(ORIGINS[origin]!)[0]!);
  };

  const fares = answer.from === from ? answer.fares : undefined;
  const trip = date >= addDays(today, 1) ? tripOn(date, today, time) : null;

  return (
    <>
      <h1 className="visually-hidden">Fare dashboard</h1>
      <form className="filters" aria-label="Flight" onSubmit={(e) => e.preventDefault()}>
        <label>From<select value={from} onChange={(e) => changeOrigin(e.target.value)}>{byName(Object.keys(ORIGINS)).map(option)}</select></label>
        <label>To<select value={to} onChange={(e) => setTo(e.target.value)}>{byName(ORIGINS[from]!).map(option)}</select></label>
        <label>Departure date<input type="date" value={date} min={addDays(today, 1)} onChange={(e) => setDate(e.target.value)} /></label>
        <label>
          Departure time
          <select value={time ?? ""} onChange={(e) => setTime(e.target.value === "" ? null : Number(e.target.value))}>
            <option value="">Any time</option>
            {TIMES.map((t, i) => <option key={t} value={i}>{t}</option>)}
          </select>
        </label>
        <label>Price you see today, € <input type="number" inputMode="decimal" min="1" placeholder="Optional" value={seen} onChange={(e) => setSeen(e.target.value)} /></label>
      </form>
      {answer.from === from && answer.failed ? (
        <p role="alert">The fares from {airportName(from)} did not load. <button type="button" onClick={() => setTries(tries + 1)}>Try again</button></p>
      ) : !trip ? (
        <p role="alert">Choose a date from tomorrow on.</p>
      ) : !fares ? (
        <p role="status">Loading fares…</p>
      ) : (
        <Answer services={fares[to] ?? {}} trip={trip} seen={Number(seen) > 0 ? Number(seen) : null} chosen={chosen} onChoose={setChosen} />
      )}
    </>
  );
}

function Answer({ services, trip, seen, chosen, onChoose }: { services: Record<string, Service>; trip: Trip; seen: number | null; chosen: string; onChoose: (airline: string) => void }) {
  const found = Object.entries(services).filter(([, s]) => flies(s, trip)).map(([airline, service]) => ({ airline, service, ...estimate(service, trip) })).sort((a, b) => a.price - b.price);
  const others = Object.keys(services).filter((airline) => !found.some((f) => f.airline === airline));
  const open = found.find((f) => f.airline === chosen) ?? found[0];
  if (!open) {
    return <p role="status">In the data, no airline flew this route directly on a {WEEKDAYS[trip.weekday]}{trip.time === null ? "" : ` between ${TIMES[trip.time]!.replace("–", " and ")}`}. Try another day or time.</p>;
  }
  const { airline, service } = open;
  const curve = bookingCurve(service, trip);
  const last = curve[0]!.price;
  const advice = seen === null ? null : adviseOn(airline, seen, open.price, trip.daysAhead);
  const waiting = advice ? { ...advice, airline: null } : afterWaiting(airline, trip.daysAhead);
  const low = Math.min(...found.map((f) => f.low)), high = Math.max(...found.map((f) => f.high));
  const x = (v: number) => ((v - low) / (high - low)) * 100;
  const at = (change: Partial<Trip>) => {
    const other = { ...trip, ...change };
    return flies(service, other) ? estimate(service, other).price : null;
  };

  return (
    <>
      {seen !== null && <Verdict airline={airline} seen={seen} usual={open.price} advice={advice} />}
      <Numbers items={[
        { label: `${airline}, today`, value: formatPrice(open.price), detail: `likely ${formatPrice(open.low)} to ${formatPrice(open.high)}` },
        { label: "The day before departure", value: formatPrice(last), detail: `${formatChange(last / open.price - 1)} compared with today` },
        waiting
          ? { label: "Higher a week later", value: formatPercent(waiting.dearer), detail: advice ? "of flights with such a fare" : waiting.airline ? `of ${waiting.airline} flights this far ahead` : "of all flights this far ahead" }
          : { label: "Higher a week later", value: "–", detail: "less than a week is left" },
        waiting
          ? { label: "Lower a week later", value: formatPercent(waiting.cheaper), detail: waiting.dearer > 0.45 ? "Waiting is a bad bet." : waiting.dearer - waiting.cheaper > 0.15 ? "Waiting is more likely to cost." : "There is no hurry yet." }
          : { label: "Lower a week later", value: "–", detail: "less than a week is left" },
      ]} />
      <div className="tiles">
        <Tile title="Airlines" note={`${trip.daysAhead} ${trip.daysAhead === 1 ? "day" : "days"} until departure, on a ${WEEKDAYS[trip.weekday]}. The range holds about 8 of 10 fares.`}>
          <ul className="airlines">
            {found.map((f) => (
              <li key={f.airline}>
                <button type="button" aria-pressed={f.airline === airline} onClick={() => onChoose(f.airline)}>
                  <span>{f.airline}</span><strong>{formatPrice(f.price)}</strong>
                  <span className="range" aria-hidden="true"><span style={{ left: `${x(f.low)}%`, right: `${100 - x(f.high)}%` }} /><i style={{ left: `${x(f.price)}%` }} /></span>
                </button>
              </li>
            ))}
          </ul>
          {others.length > 0 && <p className="muted">Not on this day and time: {others.join(", ")}.</p>}
        </Tile>
        <Tile wide title="If you wait" note={trip.daysAhead > LAST_CHECK ? `The data starts ${LAST_CHECK} days before departure, so today's estimate is the one for that day.` : "The likely fare of this flight on every day until departure."}>
          <LineChart
            lines={[{ name: airline, values: curve.map((c) => c.price) }]} format={formatPrice}
            marker={{ days: CHECKS[nearestCheck(trip.daysAhead)]!, text: trip.daysAhead > LAST_CHECK ? `${LAST_CHECK} days` : "Today" }}
            label={`Line chart: typical fare from ${formatPrice(curve.at(-1)!.price)}, ${LAST_CHECK} days before departure, to ${formatPrice(last)} on the day before.`}
          />
        </Tile>
        <Tile title="Other weekdays"><Columns names={WEEKDAYS} short={WEEKDAYS.map((d) => d.slice(0, 2))} values={WEEKDAYS.map((_, weekday) => at({ weekday }))} chosen={trip.weekday} format={formatPrice} label="Fare by weekday" /></Tile>
        <Tile title="Other times"><Columns names={TIMES} short={SHORT_TIMES} values={TIMES.map((_, time) => at({ time }))} chosen={trip.time ?? undefined} format={formatPrice} label="Fare by time of departure" /></Tile>
        <Tile title="Why this price" note={`Learned from ${service.flights.toLocaleString("en-GB")} flights.`}>
          <table>
            <tbody>
              {open.steps.map((s) => <tr key={s.name}><th scope="row">{s.name}</th><td>{s.percent !== null && formatChange(s.percent)}</td><td>{formatPrice(s.price)}</td></tr>)}
            </tbody>
          </table>
        </Tile>
      </div>
      <p className="muted">Month of the flight: {MONTHS[trip.month]}. One adult, economy, one way, direct, without bags.</p>
    </>
  );
}

function Verdict({ airline, seen, usual, advice }: { airline: string; seen: number; usual: number; advice: ReturnType<typeof adviseOn> }) {
  const difference = seen / usual - 1;
  const place = Math.abs(difference) < 0.05 ? "about the usual fare" : `${formatPercent(Math.abs(difference))} ${difference < 0 ? "below" : "above"} the usual fare`;
  const answer = !advice
    ? { title: "Book soon", text: "Less than a week is left, and fares rarely fall in the last days." }
    : advice.book
      ? { title: "Book now", text: `Such fares were higher a week later ${formatPercent(advice.dearer)} of the time, and lower ${formatPercent(advice.cheaper)} of the time.` }
      : { title: "No clear answer", text: `Such fares were higher a week later ${formatPercent(advice.dearer)} of the time, and lower ${formatPercent(advice.cheaper)} of the time. In my tests, waiting in such cases saved little or nothing on average.` };
  return (
    <div className="verdict" role="status">
      <strong>{answer.title}</strong>
      <p>{formatPrice(seen)} is {place} of {airline} today. {answer.text}</p>
    </div>
  );
}
