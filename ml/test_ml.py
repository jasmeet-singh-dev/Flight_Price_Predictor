import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from ml import advice, analysis, compare, data, train
from ml.holidays import holiday_part, holiday_parts
from ml.model import FareModel, fit_spreads, look_up, price_range, weighted_median

ROOT = Path(__file__).parent.parent
REPORT = json.loads((ROOT / "src" / "data" / "report.json").read_text())


def raw(**change) -> pd.DataFrame:
    row = {
        "src": "FRA", "dst": "LHR", "airline_name": "Lufthansa", "flight_number": "LH900",
        "departure_date": "2026-03-01", "departure_datetime": "2026-03-01 08:59",
        "price_datetime": "2026-02-19 23:30", "price": 120.5, "days_to_departure": 10, "emissions": 98_500.0,
    } | change  # fmt: skip
    dates = ["departure_date", "departure_datetime", "price_datetime"]
    return pd.DataFrame([row]).astype(dict.fromkeys(dates, "datetime64[ns]"))


def fares(flights_a_day: int = 2, days: int = 120) -> pd.DataFrame:
    """Two airlines on two routes. Fares double on the last check day, and Sundays cost 20% more. Noise of 5%."""
    noise = np.random.default_rng(0)
    rows = [
        {
            "origin": "FRA", "destination": to, "airline": airline, "flight": f"{airline}{n}",
            "departs": departs, "seen": departs - pd.Timedelta(days=int(check)), "check": check,
            "month": departs.month, "weekday": departs.weekday(), "time": 2 + n,
            "price": base * far * (2 if check == 1 else 1) * (1.2 if departs.weekday() == 6 else 1)
            * np.exp(noise.normal(0, 0.05)),
        }
        for departs in pd.date_range("2026-01-01", periods=days)
        for to, far in (("LHR", 1), ("JFK", 5))
        for airline, base in (("Cheap", 50), ("Dear", 150))
        for n in range(flights_a_day)
        for check in (1, 7, 14, 31)
    ]  # fmt: skip
    table = pd.DataFrame(rows).astype({name: "category" for name in data.CATEGORIES})
    table["christmas"] = data.christmas(table.departs)
    table["holiday_here"] = holiday_parts(table.origin, table.departs)
    table["holiday_there"] = holiday_parts(table.destination, table.departs)
    table["co2"] = np.float32(90)
    return table.astype({name: "int8" for name in ("check", "month", "weekday", "time")} | {"price": "float32"})


@pytest.fixture(scope="module")
def table() -> pd.DataFrame:
    return fares()


def test_check_days_are_in_order_without_repeats():
    assert data.CHECKS.tolist() == sorted(set(data.CHECKS.tolist())) == REPORT["checks"]


def test_clean_reads_the_parts_of_the_date():
    row = data.clean(raw()).iloc[0]
    assert (row.month, row.weekday, row.time, row.check) == (3, 6, 2, 10)
    assert row.co2 == 98.5
    assert str(row.departs.date()) == "2026-03-01" and str(row.seen.date()) == "2026-02-19"


@pytest.mark.parametrize(("days", "check"), [(1, 1), (9, 8), (11, 10), (29, 28), (36, 35), (87, 87), (176, 87)])
def test_days_between_the_checks_go_to_the_closest_one(days, check):
    assert data.nearest_check(pd.Series([days]))[0] == check


def test_christmas_season_has_five_parts():
    days = pd.Series(
        pd.to_datetime(
            ["2026-12-18", "2026-12-19", "2026-12-25", "2026-12-30", "2026-12-31", "2027-01-05", "2027-01-06"]
        )
    )
    assert data.christmas(days).tolist() == [0, 1, 2, 3, 4, 5, 0]


def test_holidays_depend_on_the_region_of_the_airport():
    # Corpus Christi, 4 June 2026, is a holiday in Frankfurt and not in London.
    days = pd.date_range("2026-06-01", "2026-06-08")
    assert holiday_part("FRA", days).tolist() == [0, 1, 1, 2, 3, 3, 3, 0]
    assert holiday_part("LHR", days).tolist() == [0] * 8


def test_keeps_the_last_of_two_checks_on_one_day():
    rows = pd.concat([data.clean(raw(price=price)) for price in (100, 120)] + [data.clean(raw(flight_number="X"))])
    kept = data.without_repeats(rows.reset_index(drop=True))
    assert kept.price.tolist() == [120, 120.5]


def test_weighted_median_follows_the_weight():
    values, group = np.array([1, 2, 9, 5], "float32"), np.array([0, 0, 0, 1])
    assert weighted_median(values, group, np.ones(4), 2)[0].tolist() == [2, 5]
    assert weighted_median(values, group, np.array([1, 1, 5, 1]), 2)[0].tolist() == [9, 5]


def test_finds_prices_that_jump_for_one_check():
    prices = np.full((3, len(data.CHECKS)), 100, "float32")
    prices[0, 10] = 200  # back at the next check
    prices[1, 10:] = 200  # stays
    assert analysis.spikes(prices) == 1


def test_price_changes_and_lowest_price():
    prices = np.full((2, len(data.CHECKS)), 100, "float32")
    prices[0, data.CHECKS > 60] = 50
    flights = pd.DataFrame({"airline": ["Steps", "Calm"]})
    changes = analysis.price_changes(flights, prices)
    assert changes.loc["Calm", "changed"] == 0 and changes.loc["Steps", "spread"] == 2
    assert changes.loc["Steps", "changed"] == pytest.approx(1 / (len(data.CHECKS) - 1))
    assert analysis.lowest_price_window(prices) == {
        "1 to 7": 0.5, "8 to 14": 0.5, "15 to 30": 0.5, "31 to 60": 0.5, "61 to 87": 1,
    }  # fmt: skip


def test_model_finds_the_patterns_behind_the_fares(table):
    model = FareModel.fit(table)
    assert np.median(np.abs(model.predict(table) / table.price - 1)) < 0.05
    last, earlier = (table[(table.check == check) & (table.weekday == 0)].head(1) for check in (1, 31))
    assert model.predict(last)[0] / model.predict(earlier)[0] == pytest.approx(2, rel=0.15)


def test_unknown_groups_change_nothing(table):
    model = FareModel.fit(table[table.airline == "Cheap"])
    row = table[table.airline == "Dear"].head(1)
    shared = sum(look_up(model.steps[name], row) for name in ("route", "holidays", "month"))
    expected = np.exp(model.start + shared)
    assert model.predict(row) == pytest.approx(expected)


def test_small_groups_are_trusted_less():
    few, many = (FareModel.fit(fares(days=days)).steps["airline"].abs().max() for days in (3, 120))
    assert few < many


def test_range_holds_the_goal_and_rare_airlines_get_the_common_one():
    noise = np.random.default_rng(1)
    estimate = np.full(20_000, 100.0)
    price = estimate * np.exp(noise.normal(0, 0.3, len(estimate)))
    airline = pd.Series(["A"] * len(estimate), dtype="category")
    spreads = fit_spreads(airline, price, estimate)
    low, high = price_range(spreads, airline, estimate).T
    assert ((price >= low) & (price <= high)).mean() == pytest.approx(0.8, abs=0.01)
    assert price_range(spreads, pd.Series(["New"]), np.array([100.0]))[0, 1] == pytest.approx(
        100 * np.exp(spreads[""])
    )


@pytest.mark.parametrize("name", compare.MODELS)
def test_every_model_predicts_fares_it_has_not_seen(table, name):
    before, after = table[table.seen < "2026-03-15"], table[table.seen >= "2026-03-15"]
    estimate = compare.MODELS[name](before)(after)
    assert len(estimate) == len(after)
    assert compare.errors(after.price.to_numpy(), estimate)["typical"] < 0.3


def test_booking_curve_compares_each_flight_with_itself(table):
    flights, prices = analysis.prices_by_flight(table)
    assert len(flights) == table.drop_duplicates(["flight", "destination", "departs"]).shape[0]
    curve = analysis.booking_curve(flights, prices).loc["All"]
    assert curve[31] == 1 and curve[1] == pytest.approx(2, rel=0.03) and np.isnan(curve[87])


def test_waiting_looks_about_a_week_ahead(table):
    waiting = analysis.after_waiting(*analysis.prices_by_flight(table)).set_index(["airline", "check"])
    # From 7 days to 1 day the fare doubles, so it is always dearer. 31 days has no check 6 to 8 days later.
    assert waiting.loc[("All", 7), "dearer"] == 1 and waiting.loc[("All", 7), "cheaper"] == 0
    assert waiting.loc[("All", 14), "dearer"] < 0.5
    assert ("All", 31) not in waiting.index


def test_advice_learns_that_cheap_fares_rise(table):
    model = FareModel.fit(table)
    sale = table.assign(
        price=np.where((table.check == 14) & (table.flight == "Cheap0"), table.price / 2, table.price)
    )
    rows = advice.pairs(sale, model)
    assert set(rows.check) == {7, 14}
    learned = advice.Advice(rows)
    cheap, usual = (pd.DataFrame({"airline": ["Cheap"], "check": [14], "level": [level]}) for level in (0, 4))
    assert learned.chances(cheap).higher[0] > 0.8 > learned.chances(usual).higher[0]
    assert np.shape(learned.table("Never seen")) == (len(REPORT["advice"]["checks"]), 9, 2)


def test_weekday_of_the_flight_and_of_the_search_are_told_apart():
    table = fares(flights_a_day=3, days=300)
    table["seen"] += pd.Timedelta(days=180)  # into the months the search analysis uses
    table["seen"] -= pd.Timedelta(days=365)
    sunday = analysis.by_detail(table, "weekday").set_index("weekday").ratio
    assert sunday[6] / sunday[0] == pytest.approx(1.2, rel=0.03)
    search = analysis.by_search_day(table)
    assert search.ratio.to_numpy() == pytest.approx(1, abs=0.02)


def test_published_files_fit_together():
    assert train.problems(REPORT) == []
    assert set(REPORT["origins"]) == {path.stem for path in (ROOT / "public" / "fares").glob("*.json")}
    assert REPORT["offered"] == sum(map(len, REPORT["origins"].values()))


def test_refuses_to_publish_a_bad_model():
    bad = json.loads(json.dumps(REPORT))
    bad["prices"], bad["test"]["inside"] = 5, 0.5
    for row in bad["test"]["models"]:
        row["typical"] = 0.5
    bad["advice"]["test"]["book_lower"] = 0.5
    assert len(train.problems(bad)) == 4
