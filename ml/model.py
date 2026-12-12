"""The fare model: start with the typical fare of a route and adjust it one detail at a time.

Each adjustment is the median difference that is left in its group, on a logarithmic scale, so it is a percentage.
"""

import numpy as np
import pandas as pd

ROUTE = ["origin", "destination"]
SERVICE = [*ROUTE, "airline"]
# The order matters: every step explains only what the steps before it left over.
STEPS = {
    "route": ROUTE,
    "airline": SERVICE,
    "days": ["airline", "check"],
    "days on this route": [*SERVICE, "check"],
    "christmas": ["airline", "christmas"],
    "holidays": ["holiday_here", "holiday_there"],
    "month": [*ROUTE, "month"],
    "weekday": [*SERVICE, "weekday"],
    "time": [*SERVICE, "time"],
    "weekday and days": ["airline", "weekday", "check"],
    "weekday and time": [*SERVICE, "weekday", "time"],
}
# An adjustment from this many price checks counts half, one from many more counts almost fully.
CAUTION = dict.fromkeys(STEPS, 20) | dict.fromkeys(
    ["route", "airline", "days", "christmas", "holidays", "month"], 200
)
# A price this many days old counts half as much as one from the last day.
HALF_LIFE = 120
# The first round gives the early steps some of the effects of later ones. The second corrects that.
ROUNDS = 2
GOAL = 0.8
# The range of an airline with this many prices is half its own and half the common one.
RARE = 200


class FareModel:
    def __init__(self, start: float, steps: dict[str, pd.Series]):
        self.start, self.steps = start, steps

    @classmethod
    def fit(cls, table: pd.DataFrame) -> "FareModel":
        left = np.log(table.price.to_numpy("float32"))
        start = float(np.median(left))
        left -= np.float32(start)
        age = (table.seen.max() - table.seen).dt.days.to_numpy("float32")
        weight = np.exp2(-age / HALF_LIFE)
        groups = {name: find_groups(table, columns) for name, columns in STEPS.items()}
        steps = {}
        for _ in range(ROUNDS):
            for name, (group, index) in groups.items():
                if name in steps:
                    left += steps[name].to_numpy()[group]
                median, size = weighted_median(left, group, weight, len(index))
                steps[name] = pd.Series(median * size / (size + CAUTION[name]), index, dtype="float32")
                left -= steps[name].to_numpy()[group]
        return cls(start, steps)

    def predict(self, table: pd.DataFrame) -> np.ndarray:
        """Likely price of each row. A group that was never seen changes nothing."""
        total = np.full(len(table), self.start, dtype="float32")
        for effects in self.steps.values():
            total += look_up(effects, table)
        return np.exp(total)


def find_groups(table: pd.DataFrame, columns: list[str]) -> tuple[np.ndarray, pd.MultiIndex]:
    """The number of the group of each row, and what the groups are."""
    group = table.groupby(columns, observed=True, sort=False).ngroup().to_numpy("int32")
    member = np.empty(group.max() + 1, "int64")
    member[group] = np.arange(len(group))
    return group, pd.MultiIndex.from_frame(table[columns].iloc[member])


def weighted_median(
    values: np.ndarray, group: np.ndarray, weight: np.ndarray, groups: int
) -> tuple[np.ndarray, np.ndarray]:
    """The median of each group, and its total weight."""
    order = np.lexsort((values, group))
    # The running weight over all groups. The median is where it passes half of a group's own weight.
    running = np.cumsum(weight[order], dtype="float64")
    last = np.cumsum(np.bincount(group, minlength=groups)) - 1
    before = np.r_[0, running[last[:-1]]]
    total = running[last] - before
    middle = np.minimum(np.searchsorted(running, before + total / 2), last)
    return values[order[middle]], total


def look_up(effects: pd.Series, table: pd.DataFrame) -> np.ndarray:
    """The adjustment of each row, 0 where its group is unknown. Works in pieces to save memory."""
    keys = effects.reset_index(name="effect")
    columns = list(effects.index.names)
    for name in columns:
        if isinstance(table[name].dtype, pd.CategoricalDtype):
            keys[name] = keys[name].astype(str).astype(table[name].dtype)
    keys = keys.dropna()
    pieces = [table[columns].iloc[i : i + 2_000_000] for i in range(0, len(table), 2_000_000)]
    found = [piece.merge(keys, how="left", on=columns).effect.fillna(0).to_numpy("float32") for piece in pieces]
    return np.concatenate(found) if found else np.empty(0, "float32")


def fit_spreads(airline: pd.Series, price: np.ndarray, estimate: np.ndarray) -> dict[str, float]:
    """How far the price of an airline usually is from the estimate: the factor that holds 80% of the prices.

    It is the same upwards and downwards. Use estimates for fares that the model has not seen.
    """
    distance = pd.Series(np.abs(np.log(price / estimate)), index=airline.index)
    every = float(distance.quantile(GOAL))
    groups = distance.groupby(airline, observed=True).agg([lambda d: d.quantile(GOAL), "size"])
    groups.columns = ["spread", "size"]
    weight = groups["size"] / (groups["size"] + RARE)
    return {"": every, **(weight * groups.spread + (1 - weight) * every).to_dict()}


def price_range(spreads: dict[str, float], airline: pd.Series, estimate: np.ndarray) -> np.ndarray:
    factor = np.exp(airline.astype(str).map(spreads).fillna(spreads[""]).to_numpy("float64"))
    return np.column_stack([estimate / factor, estimate * factor])
