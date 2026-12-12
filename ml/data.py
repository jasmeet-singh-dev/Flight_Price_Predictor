"""Download the fares and make them small enough to work with: 20.5 million rows in about 600 MB of memory."""

import hashlib
import shutil
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from ml.holidays import holiday_parts

PAGE = "https://www.kaggle.com/datasets/daniilchuhai/flights-test"
URL = "https://www.kaggle.com/api/v1/datasets/download/daniilchuhai/flights-test"
FILE = "flights_clean.parquet"
SHA256 = "629d4482b015e81f1c9779de32355c63636fc13a2db5c61cdf865ffc7efc7e14"
CACHE = Path(__file__).parent / ".cache"

# Days before departure on which almost every flight was checked. Less than 1% of the rows lie between them.
CHECKS = np.array([*range(1, 9), *range(10, 32, 2), *range(31, 88, 4)])
CHECKS.sort()
# First and last day, as month and day: before the holidays, Christmas, between the years,
# New Year's Eve, the way back.
CHRISTMAS = [(1219, 1223), (1224, 1225), (1226, 1230), (1231, 1231), (101, 105)]
NAMES = {"src": "origin", "dst": "destination", "airline_name": "airline", "flight_number": "flight"}
COLUMNS = [
    *NAMES, "departure_date", "price_datetime", "departure_datetime", "price", "days_to_departure", "emissions",
]  # fmt: skip
CATEGORIES = ["origin", "destination", "airline", "flight"]
FLIGHT = [*CATEGORIES, "departs"]


def nearest_check(days: pd.Series) -> np.ndarray:
    """The check day closest to each number of days, the later price if two are equally close."""
    middle = (CHECKS[1:] + CHECKS[:-1]) / 2
    return CHECKS[np.searchsorted(middle, days.to_numpy())].astype("int8")


def christmas(departs: pd.Series) -> np.ndarray:
    """The part of the Christmas season a flight leaves in: 1 to 5, or 0 for the rest of the year."""
    day = departs.dt.month.to_numpy() * 100 + departs.dt.day.to_numpy()
    parts = [(day >= first) & (day <= last) for first, last in CHRISTMAS]
    return np.select(parts, range(1, len(parts) + 1), 0).astype("int8")


def clean(raw: pd.DataFrame) -> pd.DataFrame:
    """One row per price check, with the parts of the date that a fare depends on."""
    table = raw.rename(columns=NAMES)
    departure = table.departure_date.dt
    leaves = table.departure_datetime.dt
    return pd.DataFrame(
        {
            **{name: table[name].astype("category") for name in CATEGORIES},
            "departs": departure.floor("D").astype("datetime64[s]"),
            "seen": table.price_datetime.dt.floor("D").astype("datetime64[s]"),
            "check": nearest_check(table.days_to_departure),
            "month": departure.month.astype("int8"),
            "weekday": departure.day_of_week.astype("int8"),
            # Blocks of three hours: 0 is midnight to 3:00.
            "time": (leaves.hour // 3).astype("int8"),
            "price": table.price.astype("float32"),
            "co2": (table.emissions / 1000).astype("float32"),  # kg for one passenger
        }
    )


def without_repeats(fares: pd.DataFrame) -> pd.DataFrame:
    """The last price of a flight on each day, as some days it was checked twice. Needs rows in order of time."""
    flight = fares.groupby(FLIGHT, observed=True, sort=False).ngroup().to_numpy("int64")
    day = fares.seen.to_numpy().astype("datetime64[D]").astype("int64")
    return fares[~pd.Series(flight * 100_000 + day).duplicated(keep="last").to_numpy()].reset_index(drop=True)


def download() -> Path:
    """The file of the dataset, checked against the version this project was written for."""
    path = CACHE / FILE
    if not path.exists():
        CACHE.mkdir(exist_ok=True)
        archive, part = CACHE / "download.zip", CACHE / "download.part"
        print(f"Downloading 480 MB from {PAGE}")
        with urllib.request.urlopen(URL, timeout=60) as answer, archive.open("wb") as file:
            shutil.copyfileobj(answer, file)
        with zipfile.ZipFile(archive) as files, files.open(FILE) as source, part.open("wb") as target:
            shutil.copyfileobj(source, target)
        archive.unlink()
        with part.open("rb") as file:
            found = hashlib.file_digest(file, "sha256").hexdigest()
        if found != SHA256:
            raise ValueError(f"The dataset has changed (SHA-256 {found}). Check it, then update ml/data.py.")
        part.rename(path)
    return path


def load(repeats: bool = False) -> pd.DataFrame:
    """All fares, by default without repeated checks. The first call takes minutes, later ones a moment."""
    small = CACHE / "fares-2.parquet"
    if not small.exists():
        source = pq.ParquetFile(download())
        part, writer = small.with_suffix(".part"), None
        # The file is one block of 2 GB, so it is read in pieces.
        for batch in source.iter_batches(500_000, columns=COLUMNS):
            piece = pa.Table.from_pandas(clean(batch.to_pandas()), preserve_index=False)
            names = pa.schema([f.with_type(pa.string()) if f.name in CATEGORIES else f for f in piece.schema])
            piece = piece.cast(names).replace_schema_metadata(None)
            writer = writer or pq.ParquetWriter(part, piece.schema, compression="zstd")
            writer.write_table(piece)
        writer.close()
        part.rename(small)
    table = pq.read_table(small, read_dictionary=CATEGORIES)
    for name in CATEGORIES:
        column = pc.cast(table[name].unify_dictionaries(), pa.dictionary(pa.int32(), pa.string()))
        table = table.set_column(table.schema.get_field_index(name), name, column)
    fares = table.to_pandas(self_destruct=True, split_blocks=True)
    fares["christmas"] = christmas(fares.departs)
    fares["holiday_here"] = holiday_parts(fares.origin, fares.departs)
    fares["holiday_there"] = holiday_parts(fares.destination, fares.departs)
    return fares if repeats else without_repeats(fares)
