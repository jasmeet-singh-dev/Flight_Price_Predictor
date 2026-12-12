"""Book now or wait? What happened to fares that were as cheap or as dear as the one a visitor sees today."""

import numpy as np
import pandas as pd

from ml.analysis import SAME, week_later
from ml.data import CHECKS, FLIGHT
from ml.model import FareModel

# How far a fare is from the estimate, on a logarithmic scale: level 0 is unusually cheap, level 8 unusually dear.
LEVELS = [-0.5, -0.3, -0.15, -0.05, 0.05, 0.15, 0.3, 0.5]
# The advice is to book if a rise is this much more likely than a fall.
CLEAR = 0.3
CAUTION = 200
OUTCOMES = ["lower", "higher"]


def pairs(table: pd.DataFrame, model: FareModel) -> pd.DataFrame:
    """Every fare with the fare of the same flight a week later. The model must not have seen these fares."""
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


def cautious(groups: pd.DataFrame, usual: pd.DataFrame | pd.Series) -> pd.DataFrame:
    """The share of each outcome in each group, moved towards the usual one where a group has few fares."""
    size = groups[("lower", "size")]
    return pd.DataFrame(
        {name: (groups[(name, "mean")] * size + usual[name] * CAUTION) / (size + CAUTION) for name in OUTCOMES}
    )


class Advice:
    def __init__(self, rows: pd.DataFrame):
        common = rows.groupby(["check", "level"])[OUTCOMES].agg(["mean", "size"])
        self.common = cautious(common, rows[OUTCOMES].mean())
        own = rows.groupby(["airline", "check", "level"], observed=True)[OUTCOMES].agg(["mean", "size"])
        usual = self.common.reindex(own.index.droplevel("airline")).set_axis(own.index)
        self.own = cautious(own, usual)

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
