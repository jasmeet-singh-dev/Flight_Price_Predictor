"""The website and an API with the same estimates.

Run as `uvicorn server.app:app`. Interactive documentation is at /docs.
"""

import json
import math
import os
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query
from fastapi.staticfiles import StaticFiles

SITE = Path(os.environ.get("SITE_DIR", "dist"))
# The build copies the files in public/ to the website.
FOLDER = next(folder for folder in (SITE / "fares", Path("public/fares")) if folder.is_dir())
FARES = {path.stem: json.loads(path.read_text()) for path in sorted(FOLDER.glob("*.json"))}
# The days before departure in each list of `days`, as in ml/data.py.
CHECKS = [*range(1, 9), *range(10, 31, 2), *range(31, 88, 4)]

CHRISTMAS = [(1219, 1223), (1224, 1225), (1226, 1230), (1231, 1231), (101, 105)]

app = FastAPI(
    title="Flight Price Predictor", description="Likely one-way economy fares for direct flights, in euros."
)


@app.get("/api/routes")
def routes() -> dict[str, list[str]]:
    """The destinations from each airport, as IATA codes."""
    return {origin: list(fares) for origin, fares in FARES.items()}


@app.get("/api/estimate")
def estimate(
    origin: Annotated[str, Query(examples=["FRA"])],
    destination: Annotated[str, Query(examples=["LHR"])],
    departs: Annotated[date, Query(description="Day of the flight, from tomorrow on")],
    hour: Annotated[int | None, Query(ge=0, le=23, description="Hour of departure, if it matters")] = None,
) -> dict:
    """The likely fare of each airline, cheapest first. The range should hold the real fare 80% of the time."""
    today = datetime.now(UTC).date()
    ahead = (departs - today).days
    if ahead < 1 or departs > today + timedelta(days=365):
        raise HTTPException(422, "Choose a day between tomorrow and one year from now.")
    airlines = FARES.get(origin.upper(), {}).get(destination.upper())
    if airlines is None:
        raise HTTPException(404, "There are no fares for this route. /api/routes lists all routes.")
    check = min(range(len(CHECKS)), key=lambda i: abs(CHECKS[i] - ahead))
    day = departs.month * 100 + departs.day
    christmas = next((i for i, (first, last) in enumerate(CHRISTMAS, 1) if first <= day <= last), 0)
    fares = []
    for airline, service in airlines.items():
        weekday = service["weekday"][departs.weekday()]
        time = 0 if hour is None else service["time"][hour // 3]
        if weekday is None or time is None:
            continue  # It does not fly then.
        season = service["christmas"][christmas] + service["month"][departs.month - 1]
        log = service["base"] + service["days"][check] + season + weekday + time
        low, fare, high = (round(math.exp((log + side * service["spread"]) / 1000), 2) for side in (-1, 0, 1))
        fares.append({"airline": airline, "fare": fare, "low": low, "high": high})
    return {"days_ahead": ahead, "currency": "EUR", "fares": sorted(fares, key=lambda f: f["fare"])}


# Last, because it answers every other address. Missing during development, when Vite serves the website.
if SITE.is_dir():
    app.mount("/", StaticFiles(directory=SITE, html=True))
