import { readFileSync } from "node:fs";

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "./App";
import report from "./data/report.json";
import { addDays, adviseOn, CHECKS, estimate, type Fares, nearestCheck, todayHere, tripOn } from "./lib/fares";

const read = (origin: string) => JSON.parse(readFileSync(`public/fares/${origin}.json`, "utf8")) as Fares;
const open = (hash: string) => {
  window.location.hash = hash;
  render(<App />);
};
// jsdom has no WebGL.
vi.mock("./scenes/routes", () => ({ show: () => () => {} }));
let offline = false;

beforeEach(() => {
  offline = false;
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (offline) throw new TypeError("Failed to fetch");
    return Response.json(read(/(\w+)\.json$/.exec(String(input))![1]!));
  });
});

describe("estimate", () => {
  it.each(report.examples)("agrees with the Python model for $airline from $origin to $destination", (e) => {
    const service = read(e.origin)[e.destination]![e.airline]!;
    const { price, low, high, steps } = estimate(service, { daysAhead: e.check, christmas: e.christmas, month: e.month - 1, weekday: e.weekday, time: e.time });
    expect(Math.abs(price / e.price - 1)).toBeLessThan(0.005);
    expect(low).toBeLessThan(price);
    expect(high).toBeGreaterThan(price);
    expect(steps.at(-1)!.price).toBeCloseTo(price);
  });

  it("uses the closest check day, and the last one for flights far ahead", () => {
    expect(CHECKS[nearestCheck(9)]).toBe(8);
    expect(CHECKS[nearestCheck(86)]).toBe(87);
    expect(CHECKS[nearestCheck(300)]).toBe(87);
  });

  it("reads dates without time zones", () => {
    expect(tripOn("2026-12-24", "2026-12-12", null)).toEqual({ daysAhead: 12, christmas: 2, month: 11, weekday: 3, time: null });
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("advice", () => {
  it("says to book an unusually cheap fare, and is less sure about a dear one", () => {
    const cheap = adviseOn("Lufthansa", 60, 120, 16)!, dear = adviseOn("Lufthansa", 240, 120, 16)!;
    expect(cheap.book).toBe(true);
    expect(cheap.dearer).toBeGreaterThan(dear.dearer);
    expect(adviseOn("Unknown airline", 100, 100, 30)).not.toBeNull();
    expect(adviseOn("Lufthansa", 100, 100, 5)).toBeNull();
  });
});

it("offers only routes that have fares", () => {
  for (const [origin, destinations] of Object.entries(report.origins)) {
    const fares = read(origin);
    expect(Object.keys(fares).sort()).toEqual(destinations);
    for (const code of [origin, ...destinations]) expect(report.airports).toHaveProperty(code);
  }
});

describe("fare finder", () => {
  it("lists the airlines from cheap to dear and explains the chosen one", async () => {
    open("#/dashboard");
    const list = within(await screen.findByRole("region", { name: "Airlines" }));
    const buttons = list.getAllByRole("button");
    const prices = buttons.map((b) => Number(/€([\d,]+)/.exec(b.textContent!)![1]!.replace(",", "")));
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    await userEvent.click(buttons.at(-1)!);
    expect(buttons.at(-1)).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("heading", { name: "Why this price" })).toBeVisible();
    expect(screen.getByRole("rowheader", { name: "Days until departure" })).toBeVisible();
  });

  it("changes the destination when the new origin has no flights there", async () => {
    open("#/dashboard");
    await screen.findByRole("region", { name: "Airlines" });
    const origin = Object.entries(report.origins).find(([, to]) => !to.includes("LHR"))![0];
    await userEvent.selectOptions(screen.getByLabelText("From"), origin);
    expect(report.origins[origin as "FRA"]).toContain((screen.getByLabelText<HTMLSelectElement>("To")).value);
    await waitFor(() => expect(screen.queryByText("Loading fares…")).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("answers for the price a visitor sees", async () => {
    open("#/dashboard");
    await screen.findByRole("region", { name: "Airlines" });
    await userEvent.type(screen.getByLabelText(/Price you see today/), "30");
    expect(screen.getByText(/^€30 is \d+% below the usual fare/)).toBeVisible();
  });

  it("refuses a date in the past", async () => {
    open("#/dashboard");
    const date = screen.getByLabelText("Departure date");
    await userEvent.clear(date);
    await userEvent.type(date, addDays(todayHere(), -3));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a date from tomorrow on.");
  });

  it("says when the fares do not load, and tries again", async () => {
    offline = true;
    open("#/dashboard");
    await userEvent.selectOptions(screen.getByLabelText("From"), "MUC");
    expect(await screen.findByRole("alert")).toHaveTextContent("did not load");
    offline = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("region", { name: "Airlines" })).toBeVisible();
  });
});

it.each([["#/", /When should you book/], ["#/market", /When to book, and when to fly/], ["#/model", /How good are the estimates/], ["#/dashboard", /Fare dashboard/], ["#/nowhere", /When should you book/]])("shows the page at %s", (hash, title) => {
  open(hash);
  expect(screen.getByRole("heading", { level: 1, name: title })).toBeVisible();
});

it("switches between dark and light, and remembers the choice", async () => {
  open("#/");
  await userEvent.click(screen.getByRole("button", { name: "Use light mode" }));
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(localStorage.getItem("theme")).toBe("light");
  await userEvent.click(screen.getByRole("button", { name: "Use dark mode" }));
  expect(document.documentElement.dataset.theme).toBe("dark");
});
