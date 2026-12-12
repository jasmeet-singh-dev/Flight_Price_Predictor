"""Compare the models, test the chosen one, and write everything the website and the API use:

python -m ml.train
"""

import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

from ml import advice, analysis
from ml.compare import MODELS, errors
from ml.data import CHECKS, CHRISTMAS, PAGE, load
from ml.holidays import AIRPORTS, free_days
from ml.model import SERVICE, FareModel, fit_spreads, look_up, price_range

ROOT = Path(__file__).parent.parent
REPORT = ROOT / "src" / "data" / "report.json"
FARES = ROOT / "public" / "fares"
HOLIDAYS = ROOT / "public" / "holidays.json"
CHOSEN = "Fare steps"
# The models are chosen on prices seen in these months, and tested once on the prices seen after them.
CHOICE, TEST = pd.Timestamp("2026-02-01"), pd.Timestamp("2026-05-01")
# The advice learns from prices seen from this day on, compared with a model that knows only earlier ones.
ADVICE = pd.Timestamp("2025-11-01")
JUDGED_ON = 1_000_000
# The website offers an airline on a route if it had this many flights and was still seen in the last months.
FLIGHTS, STILL_FLOWN = 30, TEST
GROUPS = {"1 to 7 days": (1, 7), "8 to 30 days": (8, 30), "31 to 87 days": (31, 87)}


def judge(train: pd.DataFrame, later: pd.DataFrame) -> tuple[list[dict], np.ndarray]:
    """The errors of every model on later prices, and the estimates of the chosen one."""
    price, results, chosen = later.price.to_numpy(), [], None
    for name, fit in MODELS.items():
        estimate = fit(train)(later)
        results.append({"model": name, **errors(price, estimate)})
        print(f"{name}: typically {results[-1]['typical']:.1%} off, on average {results[-1]['average']:.0f} euros")
        if name == CHOSEN:
            chosen = estimate
    return results, chosen


def test_report(test: pd.DataFrame, estimate: np.ndarray, spreads: dict[str, float]) -> dict:
    low, high = price_range(spreads, test.airline, estimate).T
    rows = test[["airline", "check", "price"]].assign(
        off=np.abs(estimate - test.price) / test.price, inside=(test.price >= low) & (test.price <= high)
    )
    airlines = rows.groupby("airline", observed=True).agg(
        prices=("price", "size"), typical=("price", "median"), off=("off", "median"), inside=("inside", "mean")
    )
    return {
        "from": f"{test.seen.min():%Y-%m-%d}",
        "to": f"{test.seen.max():%Y-%m-%d}",
        "inside": float(rows.inside.mean()),
        "days": [
            {"days": name, "off": float(part.off.median()), "inside": float(part.inside.mean())}
            for name, (first, last) in GROUPS.items()
            if len(part := rows[rows.check.between(first, last)])
        ],
        "airlines": airlines[airlines.prices >= 2000]
        .sort_values("prices", ascending=False)
        .reset_index()
        .to_dict("records"),
    }


def thousandths(values) -> list[int | None]:
    """Logarithmic adjustments as short numbers: 95 means about 10% more."""
    return [None if pd.isna(v) else round(v * 1000) for v in values]


def service_files(model: FareModel, table: pd.DataFrame, spreads: dict[str, float]) -> dict[str, dict]:
    """What the website needs to estimate any flight, by origin: the adjustments of each airline on each route, and
    those that an airline has in common on all its routes. `null`: the airline did not fly then."""
    services = table.groupby(SERVICE, observed=True).agg(last=("departs", "max")).reset_index()
    services["flights"] = table.groupby(SERVICE, observed=True)[["flight", "departs"]].apply(
        lambda group: len(group.drop_duplicates())
    ).to_numpy()  # fmt: skip
    services["co2"] = table.groupby(SERVICE, observed=True).co2.median().to_numpy()
    services = services[(services.flights >= FLIGHTS) & (services["last"] >= STILL_FLOWN)]

    def step(name: str, column: str, values) -> np.ndarray:
        grid = services[SERVICE].merge(pd.Series(values, name=column), how="cross")
        return look_up(model.steps[name], grid).reshape(len(services), -1)

    def flown(column: str, values) -> np.ndarray:
        seen = pd.MultiIndex.from_frame(
            table[[*SERVICE, column]].drop_duplicates().astype({c: str for c in SERVICE})
        )
        grid = services[SERVICE].astype(str).merge(pd.Series(values, name=column), how="cross")
        return pd.MultiIndex.from_frame(grid).isin(seen).reshape(len(services), -1)

    base = model.start + look_up(model.steps["route"], services) + look_up(model.steps["airline"], services)
    days = step("days", "check", CHECKS) + step("days on this route", "check", CHECKS)
    months = step("month", "month", range(1, 13))
    christmas = step("christmas", "christmas", range(len(CHRISTMAS) + 1))
    parts = {}
    for name, values in (("weekday", range(7)), ("time", range(8))):
        parts[name] = np.where(flown(name, values), step(name, name, values), np.nan)
    airlines = services[["airline"]].drop_duplicates()
    weeks = airlines.merge(
        pd.MultiIndex.from_product([range(7), CHECKS], names=["weekday", "check"]).to_frame(), how="cross"
    )
    weeks = look_up(model.steps["weekday and days"], weeks).reshape(len(airlines), 7, -1)
    weeks = dict(zip(airlines.airline, weeks, strict=True))
    hours = services[SERVICE].merge(
        pd.MultiIndex.from_product([range(7), range(8)], names=["weekday", "time"]).to_frame(), how="cross"
    )
    hours = look_up(model.steps["weekday and time"], hours).reshape(len(services), 7, -1)

    files: dict[str, dict] = {}
    for i, row in enumerate(services.itertuples()):
        file = files.setdefault(row.origin, {"airlines": {}, "routes": {}})
        file["airlines"][row.airline] = {"weekday_days": [thousandths(days) for days in weeks[row.airline]]}
        file["routes"].setdefault(row.destination, {})[row.airline] = {
            "base": round(float(base[i]) * 1000),
            "days": thousandths(days[i]),
            "christmas": thousandths(christmas[i]),
            "month": thousandths(months[i]),
            "weekday": thousandths(parts["weekday"][i]),
            "time": thousandths(parts["time"][i]),
            "weekday_time": [thousandths(times) for times in hours[i]],
            "co2": None if pd.isna(row.co2) else round(row.co2),
            "spread": round(spreads.get(row.airline, spreads[""]) * 1000),
            "flights": row.flights,
        }
    return files


def holiday_file(model: FareModel, airports: list[str]) -> dict:
    """The holidays of each airport, and what they add to a fare: one row for each part at the origin."""
    grid = pd.MultiIndex.from_product([range(4), range(4)], names=["holiday_here", "holiday_there"])
    effects = model.steps["holidays"].reindex(grid).fillna(0).to_numpy().reshape(4, 4)
    places = {code: AIRPORTS[code][3] for code in airports}
    return {
        "effects": [thousandths(row) for row in effects],
        "places": places,
        "days": {place: [f"{day:%Y-%m-%d}" for day in free_days(place)] for place in sorted(set(places.values()))},
    }


def book_or_wait(table: pd.DataFrame) -> dict:
    """The chances of a lower and a higher fare a week later, tested on prices after those it learned from."""
    before = advice.pairs(
        table[(table.seen >= ADVICE) & (table.seen < TEST)], FareModel.fit(table[table.seen < ADVICE])
    )
    after = advice.pairs(table[table.seen >= TEST], FareModel.fit(table[table.seen < TEST]))
    tested = advice.test(advice.Advice(before), after)
    rows = pd.concat([before, after], ignore_index=True)
    published = advice.Advice(rows)
    common = rows.airline.value_counts()
    airlines = sorted(str(name) for name in common[common >= 5000].index)
    return {
        "checks": [int(c) for c in CHECKS if analysis.week_later(c) is not None],
        "levels": advice.LEVELS,
        "clear": advice.CLEAR,
        "chances": {"All": published.table(None)} | {name: published.table(name) for name in airlines},
        "test": tested,
    }


def findings(table: pd.DataFrame) -> dict:
    """The answers of the analysis, for the website."""
    flights, prices = analysis.prices_by_flight(table)
    largest = flights.airline.value_counts().index[:12].tolist()
    curves = analysis.booking_curve(flights, prices).loc[["All", *largest]]
    waiting = analysis.after_waiting(flights, prices)
    result = {
        "flights": len(flights),
        "curves": {name: curve.round(3).tolist() for name, curve in curves.iterrows()},
        "waiting": {
            name: rows[["check", "cheaper", "dearer"]].round(3).to_numpy().tolist()
            for name, rows in waiting[waiting.n >= analysis.ENOUGH].groupby("airline")
        },
    }
    changes = analysis.price_changes(flights, prices)
    result["changes"] = changes[changes.n >= 1000][["changed", "spread"]].round(3).T.to_dict()
    result["lowest"] = analysis.lowest_price_window(prices)
    del flights, prices
    for detail in ("weekday", "month", "time"):
        result[detail] = analysis.by_detail(table, detail).ratio.round(4).tolist()
    result["search"] = analysis.by_search_day(table).ratio.round(4).tolist()
    years = analysis.year_on_year(table).ratio
    return result | {"year": {"ratio": round(float(years.median()), 3), "services": len(years)}}


def goals(report: dict) -> list[dict]:
    """The goals that were set before the test, and what it showed."""
    chosen = next(row for row in report["test"]["models"] if row["model"] == CHOSEN)
    advice_test = report["advice"]["test"]
    results = {
        "Typical error": (chosen["typical"], 0, 0.2),
        "Fares inside the range": (report["test"]["inside"], 0.78, 0.82),
        'Higher fare after "book now"': (advice_test["book_higher"], 0.65, 1),
        'Lower fare after "book now"': (advice_test["book_lower"], 0, 0.1),
    }
    return [
        {"name": name, "result": result, "from": low, "to": high, "met": low <= result <= high}
        for name, (result, low, high) in results.items()
    ]


def problems(report: dict) -> list[str]:
    """Reasons not to publish."""
    found = []
    if report["prices"] < 20_000_000:
        found.append(f"only {report['prices']} prices")
    error = {row["model"]: row["typical"] for row in report["test"]["models"]}
    if error[CHOSEN] >= min(error[name] for name in list(MODELS)[:2]):
        found.append("the model is not better than a simple guess")
    if report["advice"]["test"]["book_higher"] < 3 * report["advice"]["test"]["book_lower"]:
        found.append("the advice to book is not clear enough")
    if not 0.7 <= report["test"]["inside"] <= 0.9:
        found.append(f"the range holds {report['test']['inside']:.0%} of the prices instead of 80%")
    return found


def examples(model: FareModel, table: pd.DataFrame, files: dict[str, dict]) -> list[dict]:
    """Some estimates of the model itself. A test checks that the website and the API give the same ones."""
    special = table[(table.christmas == 1) | (table.holiday_here == 2)]
    rows = pd.concat([special.sample(50, random_state=0), table.sample(4000, random_state=0)])
    offered = [
        r.airline in files.get(r.origin, {"routes": {}})["routes"].get(r.destination, {})
        for r in rows.itertuples()
    ]
    rows = rows[offered].drop_duplicates("origin").head(12)
    columns = [*SERVICE, "check", "christmas", "holiday_here", "holiday_there", "month", "weekday", "time"]
    return rows[columns].assign(price=model.predict(rows).astype(float).round(2)).to_dict("records")


def main() -> None:
    table = load()
    report = {
        "source": PAGE, "prices": len(table), "checks": CHECKS.tolist(),
        "routes": len(table[SERVICE[:2]].drop_duplicates()), "airlines": table.airline.nunique(),
        "from": f"{table.seen.min():%Y-%m-%d}", "to": f"{table.seen.max():%Y-%m-%d}",
    }  # fmt: skip
    report["findings"] = findings(table)

    report["advice"] = book_or_wait(table)
    print("Advice in the test:", report["advice"]["test"])
    print("Choosing on prices from", CHOICE.date())
    later = table[(table.seen >= CHOICE) & (table.seen < TEST)].sample(JUDGED_ON, random_state=0)
    choice, estimate = judge(table[table.seen < CHOICE], later)
    spreads = fit_spreads(later.airline, later.price.to_numpy(), estimate)

    print("Testing on prices from", TEST.date())
    test = table[table.seen >= TEST].sample(JUDGED_ON, random_state=0)
    tested, estimate = judge(table[table.seen < TEST], test)
    report["choice"] = choice
    report["test"] = {"models": tested, **test_report(test, estimate, spreads)}
    report["goals"] = goals(report)
    if found := problems(report):
        raise SystemExit("Not published: " + "; ".join(found))
    del later, test

    # The published model learns from all prices, also from those of the test.
    model = FareModel.fit(table)
    files = service_files(model, table, spreads)
    report["examples"] = examples(model, table, files)
    used = sorted(set(files) | {d for file in files.values() for d in file["routes"]})
    report["airports"] = {code: AIRPORTS[code][:3] for code in used}
    report["origins"] = {origin: sorted(files[origin]["routes"]) for origin in sorted(files)}
    report["offered"] = sum(len(file["routes"]) for file in files.values())

    FARES.mkdir(parents=True, exist_ok=True)
    for old in FARES.glob("*.json"):
        old.unlink()
    for origin, file in files.items():
        text = json.dumps(
            {part: dict(sorted(entries.items())) for part, entries in file.items()},
            ensure_ascii=False,
            separators=(",", ":"),
        )
        (FARES / f"{origin}.json").write_text(text + "\n")
    holidays = holiday_file(model, used)
    HOLIDAYS.write_text(json.dumps(holidays, separators=(",", ":")) + "\n")
    # Before, on and after a holiday at the origin, when there is none at the destination.
    report["findings"]["holidays"] = [round(math.exp(row[0] / 1000), 3) for row in holidays["effects"][1:]]
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n")
    print(f"The range held {report['test']['inside']:.0%} of the test prices. Wrote {len(files)} origins.")


if __name__ == "__main__":
    main()
