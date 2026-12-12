"""The questions of the analysis. The notebook and the website use the same answers."""

import numpy as np
import pandas as pd

from ml.data import CHECKS, FLIGHT
from ml.model import SERVICE

# Groups with fewer price checks are left out of comparisons.
ENOUGH = 200
# Prices that differ by less than this count as the same.
SAME = 0.05
# Flights with fewer checks than this say little about how their price moves.
OFTEN = 20
WINDOWS = {"1 to 7": (1, 7), "8 to 14": (8, 14), "15 to 30": (15, 30), "31 to 60": (31, 60), "61 to 87": (61, 87)}


def week_later(check: int) -> int | None:
    """The check day about a week (6 to 8 days) closer to departure."""
    later = [int(c) for c in CHECKS if 6 <= check - c <= 8]
    return min(later, key=lambda c: abs(check - c - 7)) if later else None


def prices_by_flight(table: pd.DataFrame) -> tuple[pd.DataFrame, np.ndarray]:
    """One row per flight and date, and its price on every check day. NaN if it was sold out or not checked."""
    flights = table.groupby(FLIGHT, observed=True).ngroup().to_numpy("int32")
    prices = np.full((flights.max() + 1, len(CHECKS)), np.nan, dtype="float32")
    prices[flights, np.searchsorted(CHECKS, table.check)] = table.price
    first = np.unique(flights, return_index=True)[1]
    return table[[*SERVICE, "departs"]].iloc[first].reset_index(drop=True), prices


def booking_curve(flights: pd.DataFrame, prices: np.ndarray, against: int = 31) -> pd.DataFrame:
    """The price on each check day as a multiple of the same flight's price 31 days before departure.

    Every flight is compared with itself, so it does not matter that dear routes were checked more often.
    """
    ratio = pd.DataFrame(prices / prices[:, [np.searchsorted(CHECKS, against)]], columns=CHECKS)
    curves = ratio.groupby(flights.airline, observed=True).median()
    curves.loc["All"] = ratio.median()
    return curves


def after_waiting(flights: pd.DataFrame, prices: np.ndarray) -> pd.DataFrame:
    """What happened to the price of the same flight about a week later (6 to 8 days), by airline and check day.

    A flight that was sold out by then has no later price and is missing, so waiting looks a little too good.
    """
    rows = []
    for i, days in enumerate(CHECKS):
        if (later := week_later(days)) is None:
            continue
        j = np.searchsorted(CHECKS, later)
        change = pd.Series(prices[:, j] / prices[:, i] - 1).dropna()
        outcome = pd.DataFrame({"cheaper": change < -SAME, "dearer": change > SAME, "change": change})
        if change.empty:
            continue
        airline = flights.airline.iloc[change.index]
        found = outcome.groupby(airline.to_numpy(), observed=True).agg(
            cheaper=("cheaper", "mean"),
            dearer=("dearer", "mean"),
            change=("change", "median"),
            n=("change", "size"),
        )
        total = {"cheaper": outcome.cheaper.mean(), "dearer": outcome.dearer.mean()}
        found.loc["All"] = total | {"change": change.median(), "n": len(change)}
        rows.append(found.assign(check=days).rename_axis("airline").reset_index())
    return pd.concat(rows, ignore_index=True)


def price_changes(flights: pd.DataFrame, prices: np.ndarray) -> pd.DataFrame:
    """How jumpy prices are: the share of checks with a price more than 1% away from the check before, and how many
    times the lowest price of a flight its highest is."""
    often = (~np.isnan(prices)).sum(axis=1) >= OFTEN
    airline, prices = flights.airline[often].astype(str).to_numpy(), prices[often]
    changed, pairs, before = (np.zeros(len(prices), "float32") for _ in range(3))
    before[:] = np.nan
    for price in prices.T[::-1]:
        both = ~np.isnan(price) & ~np.isnan(before)
        pairs += both
        changed[both] += np.abs(price[both] / before[both] - 1) > 0.01
        before = np.where(np.isnan(price), before, price)
    rows = pd.DataFrame({"airline": airline, "changed": changed, "pairs": pairs})
    rows["spread"] = np.nanmax(prices, axis=1) / np.nanmin(prices, axis=1)
    every = pd.concat([rows, rows.assign(airline="All")]).groupby("airline")
    found = every[["changed", "pairs"]].sum()
    return pd.DataFrame(
        {"changed": found.changed / found.pairs, "spread": every.spread.median(), "n": every.size()}
    )


def spikes(prices: np.ndarray) -> int:
    """Prices that jump away and are back at the next check. A jump is 25% or more, and five times as far from the
    middle price of the flight as its prices usually are (median absolute deviation)."""
    logs = np.log(prices[(~np.isnan(prices)).sum(axis=1) >= 3])
    usual = 1.4826 * np.nanmedian(np.abs(logs - np.nanmedian(logs, axis=1)[:, None]), axis=1)
    before, here, after = logs[:, 2:], logs[:, 1:-1], logs[:, :-2]
    jump = np.abs(here - (before + after) / 2)
    back = np.abs(before - after) < SAME
    return int((back & (jump > np.maximum(5 * np.maximum(usual, SAME), 0.25)[:, None])).sum())


def lowest_price_window(prices: np.ndarray) -> dict[str, float]:
    """The share of flights whose lowest price (within 1%) was available in each part of the sale.

    The parts add up to more than 1, because the lowest price can last."""
    prices = prices[(~np.isnan(prices)).sum(axis=1) >= OFTEN]
    lowest = np.nanmin(prices, axis=1)[:, None] * 1.01
    days = {name: (first <= CHECKS) & (last >= CHECKS) for name, (first, last) in WINDOWS.items()}
    return {name: float((prices[:, part] <= lowest).any(axis=1).mean()) for name, part in days.items()}


def difference(table: pd.DataFrame, left: np.ndarray, of: str) -> pd.DataFrame:
    """Typical route's average of what is `left` of the logarithmic prices by `of`, as a ratio with a 95% interval.

    The interval comes from drawing whole routes, because fares on one route are not independent of each other.
    """
    groups = pd.Series(left, index=table.index).groupby(
        [table.origin, table.destination, table[of]], observed=True
    )
    by_route = groups.mean()[groups.size() >= ENOUGH].unstack()
    draws = np.random.default_rng(0).integers(len(by_route), size=(500, len(by_route)))
    low, high = np.quantile(np.nanmedian(by_route.to_numpy()[draws], axis=1), [0.025, 0.975], axis=0)
    return np.exp(pd.DataFrame({"ratio": by_route.median(), "low": low, "high": high})).reset_index()


def remove(table: pd.DataFrame, left: np.ndarray, columns: list[str]) -> np.ndarray:
    """Take away the average of each group, so that only differences inside the groups are left."""
    return left - pd.Series(left, index=table.index).groupby([table[c] for c in columns], observed=True).transform(
        "mean"
    )


def by_detail(table: pd.DataFrame, of: str) -> pd.DataFrame:
    """Fares by month, weekday or time of the flight, for the same airline, route and number of days ahead."""
    same = [*SERVICE, "check"] + (["month"] if of != "month" else [])
    return difference(table, remove(table, np.log(table.price), same), of)


def by_search_day(table: pd.DataFrame) -> pd.DataFrame:
    """Is there a best weekday to book? 0 is Monday. Uses the months in which prices were collected almost daily.

    The number of days ahead and the weekday of the flight together give the weekday of the search, so they cannot
    both be held fixed. Their effects are removed one after the other, until nothing changes any more.
    """
    daily = table[(table.seen >= "2025-07-01") & (table.seen < "2025-11-01")]
    daily = daily.assign(search=daily.seen.dt.day_of_week.astype("int8"))
    left = np.log(daily.price)
    for _ in range(3):
        left = remove(daily, left, [*SERVICE, "check"])
        left = remove(daily, left, [*SERVICE, "weekday"])
    return difference(daily, left, "search")


def year_on_year(table: pd.DataFrame) -> pd.DataFrame:
    """Departures in July to October 2026 against the same month of 2025: same airline, route and days ahead."""
    part = table[table.month.between(7, 10)]
    year = part.departs.dt.year.rename("year")
    groups = (
        part.groupby([*SERVICE, "month", "check", year], observed=True).price.agg(["median", "size"]).unstack()
    )
    groups = groups[(groups["size"] >= 5).all(axis=1)]["median"]
    ratio = (groups[2026] / groups[2025]).rename("ratio").reset_index()
    return ratio.groupby(SERVICE, observed=True).ratio.median().reset_index()
