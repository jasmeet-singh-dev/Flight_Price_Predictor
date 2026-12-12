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
    "month": [*ROUTE, "month"],
    "weekday": [*SERVICE, "weekday"],
    "time": [*SERVICE, "time"],
}
# An adjustment from this many price checks counts half, one from many more counts almost fully.
CAUTION = 200
GOAL = 0.8


class FareModel:
    def __init__(self, start: float, steps: dict[str, pd.Series]):
        self.start, self.steps = start, steps

    @classmethod
    def fit(cls, table: pd.DataFrame) -> "FareModel":
        left = np.log(table.price.to_numpy("float32"))
        start = float(np.median(left))
        left = left - np.float32(start)
        steps = {}
        for name, columns in STEPS.items():
            groups = pd.Series(left, index=table.index).groupby([table[c] for c in columns], observed=True)
            found = groups.agg(["median", "size"])
            steps[name] = (found["median"] * found["size"] / (found["size"] + CAUTION)).astype("float32")
            left -= look_up(steps[name], table)
        return cls(start, steps)

    def predict(self, table: pd.DataFrame) -> np.ndarray:
        """Likely price of each row. A group that was never seen changes nothing."""
        total = np.full(len(table), self.start, dtype="float32")
        for effects in self.steps.values():
            total += look_up(effects, table)
        return np.exp(total)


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
    weight = groups["size"] / (groups["size"] + CAUTION)
    return {"": every, **(weight * groups.spread + (1 - weight) * every).to_dict()}


def price_range(spreads: dict[str, float], airline: pd.Series, estimate: np.ndarray) -> np.ndarray:
    factor = np.exp(airline.astype(str).map(spreads).fillna(spreads[""]).to_numpy("float64"))
    return np.column_stack([estimate / factor, estimate * factor])
