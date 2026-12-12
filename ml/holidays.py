"""National holidays around the day of a flight, in the country of each airport."""

import json
from functools import cache
from pathlib import Path

import numpy as np
import pandas as pd
from holidays import country_holidays

# Name, latitude, longitude, and country with the region where holidays depend on it.
AIRPORTS = json.loads((Path(__file__).parent / "airports.json").read_text())
YEARS = range(2025, 2030)
BEFORE, ON, AFTER = 1, 2, 3


@cache
def free_days(place: str) -> list[pd.Timestamp]:
    """Holidays on a weekday. Those from 19 December to 6 January belong to the Christmas season of the model."""
    country, _, region = place.partition("-")
    days = pd.DatetimeIndex(sorted(country_holidays(country, subdiv=region or None, years=YEARS)))
    number = days.month * 100 + days.day
    return list(days[(days.day_of_week < 5) & (number > 106) & (number < 1219)])


def holiday_part(airport: str, days: pd.DatetimeIndex) -> np.ndarray:
    """For each day: 1 is up to 2 days before a holiday, 2 the holiday itself, 3 up to 3 days after it, or 0."""
    part = np.zeros(len(days), "int8")
    ahead = [(day - days).days.to_numpy() for day in free_days(AIRPORTS[airport][3])]
    for distance in ahead:
        part[(distance >= -3) & (distance < 0)] = AFTER
    for distance in ahead:
        part[(distance > 0) & (distance <= 2)] = BEFORE
    for distance in ahead:
        part[distance == 0] = ON
    return part


def holiday_parts(airport: pd.Series, departs: pd.Series) -> np.ndarray:
    days = pd.date_range(departs.min(), departs.max())
    parts = np.stack([holiday_part(name, days) for name in airport.cat.categories])
    return parts[airport.cat.codes, (departs - days[0]).dt.days]
