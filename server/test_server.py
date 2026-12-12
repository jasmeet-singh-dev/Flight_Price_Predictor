from datetime import UTC, datetime, timedelta

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from ml import data, holidays
from server.app import CHECKS, CHRISTMAS, FARES, app, holiday_part

client = TestClient(app)


def ask(days: int = 30, **change) -> dict:
    departs = datetime.now(UTC).date() + timedelta(days=days)
    return client.get("/api/estimate", params={"origin": "FRA", "destination": "LHR", "departs": departs} | change)


def test_uses_the_check_days_of_the_model():
    assert data.CHECKS.tolist() == CHECKS
    assert data.CHRISTMAS == CHRISTMAS


def test_every_route_has_airlines_with_complete_numbers():
    assert client.get("/api/routes").json()["FRA"] == list(FARES["FRA"])
    for fares in FARES.values():
        for airlines in fares.values():
            assert airlines
            for service in airlines.values():
                parts = ("days", "christmas", "month", "weekday", "time", "weekday_time")
                assert [len(service[part]) for part in parts] == [34, 6, 12, 7, 8, 7]


def test_estimates_each_airline_from_cheap_to_dear():
    answer = ask().json()
    assert answer["days_ahead"] == 30 and answer["fares"]
    for fare in answer["fares"]:
        assert 0 < fare["low"] < fare["fare"] < fare["high"]
    prices = [fare["fare"] for fare in answer["fares"]]
    assert prices == sorted(prices)


def test_holidays_are_the_same_as_in_the_model():
    days = pd.date_range("2026-12-01", "2027-12-31")
    for airport in ("FRA", "GLA", "JFK"):
        assert [holiday_part(airport, day.date()) for day in days] == holidays.holiday_part(airport, days).tolist()


def test_leaves_out_airlines_that_do_not_fly_at_that_hour():
    assert len(ask(hour=2).json()["fares"]) < len(ask().json()["fares"])


@pytest.mark.parametrize("change", [{"days": 0}, {"days": -5}, {"days": 400}, {"departs": "soon"}, {"hour": 24}])
def test_refuses_wrong_dates_and_hours(change):
    assert ask(**change).status_code == 422


def test_says_when_a_route_is_unknown():
    assert ask(destination="XXX").status_code == 404
