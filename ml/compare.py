"""The models that were compared, and how they are judged."""

from collections.abc import Callable

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder

from ml.model import SERVICE, FareModel, look_up

# The two models from scikit-learn learn from this many random fares, which is what fits in 8 GB of memory.
SAMPLE = 3_000_000
NUMBERS = ["check", "month", "weekday", "time", "christmas", "holiday_here", "holiday_there"]
Predictor = Callable[[pd.DataFrame], np.ndarray]


def typical(table: pd.DataFrame, columns: list[str]) -> pd.Series:
    return np.log(table.groupby(columns, observed=True).price.median())


def one_price(train: pd.DataFrame) -> Predictor:
    """The typical fare of the airline on the route, whatever the date."""
    start, effects = np.log(train.price.median()), typical(train, SERVICE)
    return lambda table: np.exp(start + look_up(effects - start, table))


def same_day(train: pd.DataFrame) -> Predictor:
    """The typical fare of the airline on the route, this many days before departure."""
    fallback, effects = one_price(train), typical(train, [*SERVICE, "check"])

    def predict(table: pd.DataFrame) -> np.ndarray:
        found = look_up(effects, table)
        return np.where(found != 0, np.exp(found), fallback(table))

    return predict


def sample(train: pd.DataFrame) -> pd.DataFrame:
    return train.sample(SAMPLE, random_state=0) if len(train) > SAMPLE else train


def linear(train: pd.DataFrame) -> Predictor:
    def features(table: pd.DataFrame) -> pd.DataFrame:
        service = table.origin.astype(str) + table.destination.astype(str) + table.airline.astype(str)
        timing = table.airline.astype(str) + table.check.astype(str)
        return pd.DataFrame({"service": service, "timing": timing}).join(
            table[["month", "weekday", "time", "christmas"]]
        )

    part = sample(train)
    model = make_pipeline(OneHotEncoder(handle_unknown="ignore", dtype="float32"), Ridge())
    model.fit(features(part), np.log(part.price))
    return lambda table: np.exp(model.predict(features(table)))


def boosting(train: pd.DataFrame) -> Predictor:
    # There are too many routes for the model's own categories, so each is described by its typical fare.
    route, service = typical(train, ["origin", "destination"]), typical(train, SERVICE)

    def features(table: pd.DataFrame) -> np.ndarray:
        codes = [table[name].cat.codes for name in ("airline", "origin", "destination")]
        numbers = [table[name] for name in NUMBERS]
        return np.column_stack([look_up(route, table), look_up(service, table), *codes, *numbers]).astype(
            "float32"
        )

    part = sample(train)
    model = HistGradientBoostingRegressor(
        loss="absolute_error", max_iter=400, learning_rate=0.1, max_leaf_nodes=511, min_samples_leaf=500,
        categorical_features=[2, 3, 4], early_stopping=False, random_state=0,
    )  # fmt: skip
    model.fit(features(part), np.log(part.price))
    return lambda table: np.exp(model.predict(features(table)))


MODELS: dict[str, Callable[[pd.DataFrame], Predictor]] = {
    "One price per airline and route": one_price,
    "Same airline, route and days ahead": same_day,
    "Linear (ridge)": linear,
    "Gradient boosting": boosting,
    "Fare steps": lambda train: FareModel.fit(train).predict,
}


def errors(price: np.ndarray, estimate: np.ndarray) -> dict[str, float]:
    """`typical`: half of the estimates are closer than this share of the price. `average`: mean error in euros."""
    away = np.abs(estimate - price)
    return {"typical": float(np.median(away / price)), "average": float(away.mean())}
