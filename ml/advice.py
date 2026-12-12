"""Book now or wait? What happened to fares that were as cheap or as dear as the one a visitor sees today."""

import numpy as np
import pandas as pd

from ml.analysis import SAME
from ml.data import CHECKS
from ml.model import FareModel

# How far a fare is from the estimate, on a logarithmic scale: level 0 is unusually cheap, level 8 unusually dear.
LEVELS = [-0.5, -0.3, -0.15, -0.05, 0.05, 0.15, 0.3, 0.5]
# The advice is to book if a rise is this much more likely than a fall.
CLEAR = 0.3
CAUTION = 200
FLIGHT = ["origin", "destination", "airline", "flight", "departs"]


def week_later(check: int) -> int | None:
    """The check day about a week (6 to 8 days) closer to departure."""
    later = [int(c) for c in CHECKS if 6 <= check - c <= 8]
    return min(later, key=lambda c: abs(check - c - 7)) if later else None


def pairs(table: pd.DataFrame, model: FareModel) -> pd.DataFrame:
    """Every fare with the fare of the same flight a week later. The model must not have seen the fares of `table`."""
    found = []
    for check in CHECKS:
        if (later := week_later(check)) is None:
            continue
        then = table.loc[table.check == later, [*FLIGHT, "price"]].rename(columns={"price": "later"})
        found.append(table[table.check == check].merge(then.drop_duplicates(FLIGHT), on=FLIGHT))
    rows = pd.concat(found, ignore_index=True)
    change = rows.later / rows.price - 1
    level = np.digitize(np.log(rows.price.to_numpy() / model.predict(rows)), LEVELS)
    return rows[["airline", "check"]].assign(
        level=level, lower=change < -SAME, higher=change > SAME, change=change
    )


class Advice:
    def __init__(self, rows: pd.DataFrame):
        outcomes = ["lower", "higher"]
        every = rows[outcomes].mean()
        common = rows.groupby(["check", "level"])[outcomes].agg(["mean", "size"])
        size = common[("lower", "size")]
        self.common = pd.DataFrame(
            {name: (common[(name, "mean")] * size + every[name] * CAUTION) / (size + CAUTION) for name in outcomes}
        )
        own = rows.groupby(["airline", "check", "level"], observed=True)[outcomes].agg(["mean", "size"])
        size = own[("lower", "size")]
        fallback = self.common.reindex(own.index.droplevel("airline"))
        self.own = pd.DataFrame(
            {
                name: (own[(name, "mean")] * size + fallback[name].to_numpy() * CAUTION) / (size + CAUTION)
                for name in outcomes
            }
        )

    def chances(self, rows: pd.DataFrame) -> pd.DataFrame:
        """How likely a lower and a higher fare a week later are, for each row."""
        keys = [rows.airline.astype(str), rows.check, rows.level]
        own = self.own.copy()
        own.index = own.index.set_levels(own.index.levels[0].astype(str), level=0)
        found = own.reindex(pd.MultiIndex.from_arrays(keys)).reset_index(drop=True)
        common = self.common.reindex(pd.MultiIndex.from_arrays(keys[1:])).reset_index(drop=True)
        return found.fillna(common).fillna(self.common.mean()).set_index(rows.index)

    def table(self, airline: str | None) -> list[list[list[float]]]:
        """For the website: [lower, higher] for each check day with a later one, then each level."""
        checks = [c for c in CHECKS if week_later(c) is not None]
        grid = pd.MultiIndex.from_product([checks, range(len(LEVELS) + 1)], names=["check", "level"]).to_frame(
            index=False
        )
        chances = self.chances(grid.assign(airline=airline or ""))
        return chances.round(3).to_numpy().reshape(len(checks), len(LEVELS) + 1, 2).tolist()


def test(advice: Advice, rows: pd.DataFrame) -> dict:
    """How the advice did on later fares."""
    chances = advice.chances(rows)
    book = chances.higher - chances.lower > CLEAR
    return {
        "flights": len(rows),
        "book": float(book.mean()),
        "book_higher": float(rows.higher[book].mean()),
        "book_lower": float(rows.lower[book].mean()),
        "else_higher": float(rows.higher[~book].mean()),
        "else_lower": float(rows.lower[~book].mean()),
    }
