import report from "../data/report.json";

/**
 * What the model knows about one airline on one route. Numbers are logarithmic, times 1000: 95 means about 10%
 * more.
 */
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
  /** For each weekday, one number for each block of three hours. */
  weekday_time: number[][];
  /** For each weekday, one number for each day in `CHECKS`. The same on all routes of the airline. */
  weekday_days: number[][];
  /** By the part of a holiday at the origin, then at the destination. The same for all airlines. */
  holidays: number[][];
  /** Kilograms for one passenger. */
  co2: number | null;
  spread: number;
  flights: number;
}
interface Holidays {
  effects: number[][];
  /** The country of each airport, with the region where holidays depend on it. */
  places: Record<string, string>;
  days: Record<string, string[]>;
}
type OwnService = Omit<Service, "weekday_days" | "holidays">;
/** The file of one origin. */
export interface FareFile {
  airlines: Record<string, Pick<Service, "weekday_days">>;
  routes: Record<string, Record<string, OwnService>>;
}
/** Destination, then airline. */
export type Fares = Record<string, Record<string, Service>>;

export interface Trip {
  daysAhead: number;
  /** 0 outside the Christmas season, otherwise the part as in ml/data.py. */
  christmas: number;
  /** 0 is no holiday, then 1 for the days before one, 2 for the holiday and 3 for the days after it. */
  holidayHere: number;
  holidayThere: number;
  /** 0 is January. */
  month: number;
  /** 0 is Monday. */
  weekday: number;
  /** `null` for any time. */
  time: number | null;
}

/** The model used here, as it is called in the report. */
export const MODEL = "Fare steps";
export const CHECKS: number[] = report.checks;
/** Name, latitude and longitude. */
export const AIRPORTS = report.airports as unknown as Record<string, [string, number, number]>;
/** The destinations from each airport. */
export const ORIGINS = report.origins as Record<string, string[]>;
export const CHANGES = report.findings.changes as Record<string, { changed: number; spread: number }>;
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const SHORT_WEEKDAYS = WEEKDAYS.map((d) => d.slice(0, 2));
export const TIMES = [
  "00:00–03:00",
  "03:00–06:00",
  "06:00–09:00",
  "09:00–12:00",
  "12:00–15:00",
  "15:00–18:00",
  "18:00–21:00",
  "21:00–24:00",
];
export const SHORT_TIMES = TIMES.map((t) => t.slice(0, 2));
export const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Date(Date.UTC(2026, i)).toLocaleString("en-GB", { month: "long", timeZone: "UTC" }),
);
export const LAST_CHECK = CHECKS.at(-1)!;

const euros = new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
export const formatPrice = (price: number) => euros.format(price);
export const formatPercent = (share: number, decimals = 0) => `${(share * 100).toFixed(decimals)}%`;

export function formatChange(difference: number): string {
  const percent = Math.round(difference * 100);
  return percent === 0 ? "same" : `${percent > 0 ? "+" : "−"}${Math.abs(percent)}%`;
}

export const airportName = (code: string) => AIRPORTS[code]?.[0] ?? code;

/** Position in `CHECKS` of the day closest to this one. */
export function nearestCheck(days: number): number {
  let best = 0;
  CHECKS.forEach((check, i) => {
    if (Math.abs(check - days) < Math.abs(CHECKS[best]! - days)) best = i;
  });
  return best;
}

export const flies = (s: Service, trip: Trip) =>
  s.weekday[trip.weekday] !== null && (trip.time === null || s.time[trip.time] !== null);

const price = (log: number) => Math.exp(log / 1000);

export type Estimate = ReturnType<typeof estimate>;
export function estimate(s: Service, trip: Trip) {
  const check = nearestCheck(trip.daysAhead);
  const { weekday, time } = trip;
  const parts = [
    { name: "Airline and route", log: s.base },
    { name: "Days until departure", log: s.days[check]! },
    { name: "Holidays", log: s.christmas[trip.christmas]! + s.holidays[trip.holidayHere]![trip.holidayThere]! },
    { name: "Month", log: s.month[trip.month]! },
    { name: "Weekday", log: (s.weekday[weekday] ?? 0) + s.weekday_days[weekday]![check]! },
    { name: "Time", log: time === null ? 0 : (s.time[time] ?? 0) + s.weekday_time[weekday]![time]! },
  ];
  let log = 0;
  const steps = parts.map((part, i) => {
    const before = price(log);
    log += part.log;
    return { name: part.name, price: price(log), percent: i === 0 ? null : price(log) / before - 1 };
  });
  return { price: price(log), low: price(log - s.spread), high: price(log + s.spread), steps };
}

export const bookingCurve = (s: Service, trip: Trip) =>
  CHECKS.map((days) => ({ days, price: estimate(s, { ...trip, daysAhead: days }).price }));

/** The last check day before the fare climbs more than 10% above its lowest, and that lowest fare. */
export function bookBy(curve: { days: number; price: number }[]) {
  const lowest = curve.reduce((best, c) => (c.price <= best.price ? c : best));
  let i = curve.indexOf(lowest);
  while (i > 0 && curve[i - 1]!.price <= lowest.price * 1.1) i -= 1;
  return { days: curve[i]!.days, lowest: lowest.price };
}

/** How often the fare of such flights was more than 5% cheaper or dearer a week later. */
export function afterWaiting(airline: string, daysAhead: number) {
  const all = report.findings.waiting as unknown as Record<string, [number, number, number][]>;
  for (const name of [airline, "All"]) {
    const row = all[name]?.reduce((a, b) => (Math.abs(b[0] - daysAhead) < Math.abs(a[0] - daysAhead) ? b : a));
    if (row && Math.abs(row[0] - Math.min(daysAhead, LAST_CHECK)) <= 4)
      return { airline: name === "All" ? null : name, cheaper: row[1], dearer: row[2] };
  }
  return null;
}

export interface Advice {
  cheaper: number;
  dearer: number;
  book: boolean;
}

const { advice } = report;
const chances = advice.chances as unknown as Record<string, [number, number][][]>;
/** For a fare seen today: the chances that the same flight is cheaper or dearer (by more than 5%) in a week. */
export function adviseOn(airline: string, seen: number, usual: number, daysAhead: number): Advice | null {
  if (daysAhead < advice.checks[0]!) return null;
  const row = advice.checks.reduce(
    (best, c, i) => (Math.abs(c - daysAhead) < Math.abs(advice.checks[best]! - daysAhead) ? i : best),
    0,
  );
  const level = advice.levels.filter((l) => Math.log(seen / usual) >= l).length;
  const [cheaper, dearer] = (chances[airline] ?? chances.All!)[row]![level]!;
  return { cheaper, dearer, book: dearer - cheaper > advice.clear };
}

const CHRISTMAS = [
  [1219, 1223],
  [1224, 1225],
  [1226, 1230],
  [1231, 1231],
  [101, 105],
] as const;
const DAY = 86_400_000;
/** Reads "2026-12-24" as a day, without time zones. */
export function tripOn(date: string, today: string, time: number | null): Omit<Trip, "holidayHere" | "holidayThere"> {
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
export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
export function todayHere(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, 10);
}

/** The same parts as in ml/holidays.py. */
export function holidayPart(holidays: Holidays, airport: string, date: string): number {
  const ahead = holidays.days[holidays.places[airport]!]!.map((day) =>
    Math.round((Date.parse(day) - Date.parse(date)) / DAY),
  );
  if (ahead.includes(0)) return 2;
  if (ahead.some((days) => days > 0 && days <= 2)) return 1;
  return ahead.some((days) => days < 0 && days >= -3) ? 3 : 0;
}

/** The files keep some numbers only once, to stay small. This adds them to every service. */
export function complete(file: FareFile, holidays: Holidays): Fares {
  const routes = Object.entries(file.routes).map(([destination, services]) => [
    destination,
    Object.fromEntries(
      Object.entries(services).map(([airline, service]) => [
        airline,
        { ...service, ...file.airlines[airline]!, holidays: holidays.effects },
      ]),
    ),
  ]);
  return Object.fromEntries(routes) as Fares;
}

async function load<T>(path: string): Promise<T> {
  const answer = await fetch(`${import.meta.env.BASE_URL}${path}`);
  if (!answer.ok) throw new Error(`${path} did not load (${answer.status})`);
  return answer.json() as Promise<T>;
}

export interface Loaded {
  fares: Fares;
  holidays: Holidays;
}
const loaded = new Map<string, Promise<Loaded>>();
export function loadFares(origin: string): Promise<Loaded> {
  let fares = loaded.get(origin);
  if (!fares) {
    fares = Promise.all([load<FareFile>(`fares/${origin}.json`), load<Holidays>("holidays.json")]).then(
      ([file, holidays]) => ({ fares: complete(file, holidays), holidays }),
    );
    // Forget a failure, so that the next try asks again.
    fares.catch(() => loaded.delete(origin));
    loaded.set(origin, fares);
  }
  return fares;
}
