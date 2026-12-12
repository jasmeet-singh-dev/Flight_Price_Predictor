import report from "../data/report.json";

/** What the model knows about one airline on one route. Numbers are logarithmic, times 1000: 95 means about 10% more. */
export interface Service {
  base: number;
  /** One number for each day in `CHECKS`. */
  days: number[];
  /** The rest of the year, then the five parts of the Christmas season. */
  christmas: number[];
  month: number[];
  /** Monday first. `null` where the airline had no flights. */
  weekday: (number | null)[];
  /** Blocks of three hours from midnight. */
  time: (number | null)[];
  spread: number;
  flights: number;
}
/** Destination, then airline. One file for each origin. */
export type Fares = Record<string, Record<string, Service>>;

export interface Trip {
  daysAhead: number;
  /** 0 outside the Christmas season, otherwise the part as in ml/data.py. */
  christmas: number;
  /** 0 is January. */
  month: number;
  /** 0 is Monday. */
  weekday: number;
  /** `null` for any time. */
  time: number | null;
}

export const CHECKS: number[] = report.checks;
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const TIMES = ["00:00–03:00", "03:00–06:00", "06:00–09:00", "09:00–12:00", "12:00–15:00", "15:00–18:00", "18:00–21:00", "21:00–24:00"];
export const SHORT_TIMES = TIMES.map((t) => t.slice(0, 2));
export const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, i)).toLocaleString("en-GB", { month: "long", timeZone: "UTC" }));
export const LAST_CHECK = CHECKS.at(-1)!;

const euros = new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
export const formatPrice = (price: number) => euros.format(price);
export const formatPercent = (share: number) => `${(share * 100).toFixed(0)}%`;

export function formatChange(difference: number): string {
  const percent = Math.round(difference * 100);
  return percent === 0 ? "same" : `${percent > 0 ? "+" : "−"}${Math.abs(percent)}%`;
}

export function airportName(code: string): string {
  const airport = (report.airports as unknown as Record<string, [string, number, number]>)[code];
  return airport ? airport[0] : code;
}

/** Position in `CHECKS` of the day closest to this one. */
export function nearestCheck(days: number): number {
  let best = 0;
  CHECKS.forEach((check, i) => {
    if (Math.abs(check - days) < Math.abs(CHECKS[best]! - days)) best = i;
  });
  return best;
}

/** The airline flies on this weekday and at this time of day. */
export const flies = (s: Service, trip: Trip) => s.weekday[trip.weekday] !== null && (trip.time === null || s.time[trip.time] !== null);

const price = (log: number) => Math.exp(log / 1000);

export function estimate(s: Service, trip: Trip) {
  const parts = [
    { name: "Airline and route", log: s.base },
    { name: "Days until departure", log: s.days[nearestCheck(trip.daysAhead)]! },
    { name: "Christmas season", log: s.christmas[trip.christmas]! },
    { name: "Month", log: s.month[trip.month]! },
    { name: "Weekday", log: s.weekday[trip.weekday] ?? 0 },
    { name: "Time", log: trip.time === null ? 0 : s.time[trip.time] ?? 0 },
  ];
  let log = 0;
  const steps = parts.map((part, i) => {
    const before = price(log);
    log += part.log;
    return { name: part.name, price: price(log), percent: i === 0 ? null : price(log) / before - 1 };
  });
  return { price: price(log), low: price(log - s.spread), high: price(log + s.spread), steps };
}

/** The estimate on every check day, for the same flight. */
export const bookingCurve = (s: Service, trip: Trip) => CHECKS.map((days) => ({ days, price: estimate(s, { ...trip, daysAhead: days }).price }));

/** How often the fare of such flights was more than 5% cheaper or dearer a week later. */
export function afterWaiting(airline: string, daysAhead: number) {
  const all = report.findings.waiting as unknown as Record<string, [number, number, number][]>;
  for (const name of [airline, "All"]) {
    const row = all[name]?.reduce((a, b) => (Math.abs(b[0] - daysAhead) < Math.abs(a[0] - daysAhead) ? b : a));
    if (row && Math.abs(row[0] - Math.min(daysAhead, LAST_CHECK)) <= 4) return { airline: name === "All" ? null : name, cheaper: row[1], dearer: row[2] };
  }
  return null;
}

const { advice } = report;
const chances = advice.chances as unknown as Record<string, [number, number][][]>;
/** For a fare seen today: the chances that the same flight is cheaper or dearer (by more than 5%) in a week. */
export function adviseOn(airline: string, seen: number, usual: number, daysAhead: number) {
  if (daysAhead < advice.checks[0]!) return null;
  const row = advice.checks.reduce((best, c, i) => (Math.abs(c - daysAhead) < Math.abs(advice.checks[best]! - daysAhead) ? i : best), 0);
  const level = advice.levels.filter((l) => Math.log(seen / usual) >= l).length;
  const [cheaper, dearer] = (chances[airline] ?? chances.All!)[row]![level]!;
  return { cheaper, dearer, book: dearer - cheaper > advice.clear };
}

const CHRISTMAS = [[1219, 1223], [1224, 1225], [1226, 1230], [1231, 1231], [101, 105]] as const;
const DAY = 86_400_000;
/** Reads "2026-12-24" as a day, without time zones. */
export function tripOn(date: string, today: string, time: number | null): Trip {
  const departs = new Date(`${date}T00:00:00Z`);
  const day = (departs.getUTCMonth() + 1) * 100 + departs.getUTCDate();
  return {
    christmas: CHRISTMAS.findIndex(([first, last]) => day >= first && day <= last) + 1,
    daysAhead: Math.round((departs.getTime() - Date.parse(`${today}T00:00:00Z`)) / DAY),
    month: departs.getUTCMonth(),
    weekday: (departs.getUTCDay() + 6) % 7,
    time,
  };
}
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
export function todayHere(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, 10);
}

const loaded = new Map<string, Promise<Fares>>();
export function loadFares(origin: string): Promise<Fares> {
  let fares = loaded.get(origin);
  if (!fares) {
    fares = fetch(`${import.meta.env.BASE_URL}fares/${origin}.json`).then((answer) => {
      if (!answer.ok) throw new Error(`The fares from ${origin} did not load (${answer.status})`);
      return answer.json() as Promise<Fares>;
    });
    // Forget a failure, so that the next try asks again.
    fares.catch(() => loaded.delete(origin));
    loaded.set(origin, fares);
  }
  return fares;
}
