import report from "../data/report.json";
import {
  addDays,
  type Advice,
  afterWaiting,
  bookBy,
  CHANGES,
  type Estimate,
  estimate,
  flies,
  formatChange,
  formatPercent,
  formatPrice,
  type Service,
  TIMES,
  type Trip,
  WEEKDAYS,
} from "./fares";

export interface KeyNumber {
  label: string;
  value: string;
  detail: string;
}

/** One airline on the route, with its estimate for the trip. */
export interface Offer extends Estimate {
  airline: string;
  service: Service;
}

/** The advice looks one week ahead, so it needs at least this many days. */
const WEEK = report.advice.checks[0]!;
const dates = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

/** The fare with something changed, for example the weekday. `null` if the airline does not fly then. */
export function fareAt(service: Service, trip: Trip, change: Partial<Trip>): number | null {
  const other = { ...trip, ...change };
  return flies(service, other) ? estimate(service, other).price : null;
}

function cheapest(names: string[], priceOf: (index: number) => number | null) {
  return names
    .map((name, i) => ({ name, price: priceOf(i) ?? Infinity }))
    .reduce((best, other) => (other.price < best.price ? other : best));
}

/** What usually happens within a week or, with less than a week left, when the flight would be cheapest. */
function outlookNumbers({ airline, service }: Offer, trip: Trip, advice: Advice | null): KeyNumber[] {
  const waiting = advice ?? (trip.daysAhead < WEEK ? null : afterWaiting(airline, trip.daysAhead));
  if (waiting) {
    const outlook = waiting.dearer - waiting.cheaper;
    return [
      {
        label: "Risk of a rise within a week",
        value: formatPercent(waiting.dearer),
        detail: outlook > 0.3 ? "High: booking early is safer" : outlook > 0.1 ? "Moderate" : "Balanced",
      },
      {
        label: "Chance of a drop within a week",
        value: formatPercent(waiting.cheaper),
        detail: advice ? "for fares at your price" : "by more than 5%",
      },
    ];
  }
  const day = cheapest(WEEKDAYS, (weekday) => fareAt(service, trip, { weekday }));
  const hours = cheapest(TIMES, (time) => fareAt(service, trip, { time }));
  return [
    { label: "Cheapest weekday", value: day.name, detail: `${formatPrice(day.price)} with ${airline}` },
    { label: "Cheapest departure time", value: hours.name, detail: `${formatPrice(hours.price)} with ${airline}` },
  ];
}

function emissions({ service }: Offer, offers: Offer[]): KeyNumber {
  const label = "CO₂ for one passenger";
  const { co2 } = service;
  if (co2 === null) return { label, value: "Not known", detail: "" };
  const cleanest = offers
    .filter((o) => o.service.co2 !== null)
    .reduce((best, o) => (o.service.co2! < best.service.co2! ? o : best));
  let detail = `${formatChange(co2 / cleanest.service.co2! - 1)} compared with ${cleanest.airline}`;
  if (cleanest.service.co2 === co2) detail = "lowest on this route";
  if (offers.length === 1) detail = "one way";
  return { label, value: `${co2} kg`, detail };
}

/** The eight numbers above the charts of the dashboard. */
export function keyNumbers(
  open: Offer,
  offers: Offer[],
  curve: { days: number; price: number }[],
  trip: Trip,
  today: string,
  advice: Advice | null,
): KeyNumber[] {
  const last = curve[0]!.price;
  const best = bookBy(curve);
  const late = curve.filter((c) => c.days <= 7);
  const saving = late.reduce((sum, c) => sum + c.price, 0) / late.length - open.price;
  const { changed } = CHANGES[open.airline] ?? CHANGES.All!;
  return [
    {
      label: `Expected fare, ${open.airline}`,
      value: formatPrice(open.price),
      detail: `likely ${formatPrice(open.low)} to ${formatPrice(open.high)}`,
    },
    {
      label: "Fare on the day before",
      value: formatPrice(last),
      detail: `${formatChange(last / open.price - 1)} compared with today`,
    },
    ...outlookNumbers(open, trip, advice),
    {
      label: "Best booked by",
      value: dates.format(Date.parse(addDays(today, trip.daysAhead - best.days))),
      detail: `${best.days} days before, ${trip.daysAhead < best.days ? "already passed" : "dearer after that"}`,
    },
    trip.daysAhead > 7
      ? {
          label: "Saving against the last week",
          value: formatPrice(Math.max(saving, 0)),
          detail: "if you book at today's fare",
        }
      : {
          label: "Cost of booking late",
          value: formatPrice(Math.max(open.price - best.lowest, 0)),
          detail: "compared with the lowest fare",
        },
    {
      label: "Price stability",
      value: changed < 0.4 ? "Calm" : changed < 0.6 ? "Medium" : "Jumpy",
      detail: `the price changed in ${formatPercent(changed)} of checks`,
    },
    emissions(open, offers),
  ];
}
