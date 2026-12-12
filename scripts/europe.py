"""Make src/data/europe.json, the map on the welcome page, from Natural Earth (public domain).

pip install shapely
python scripts/europe.py ne_50m_admin_0_countries.geojson
"""

import json
import sys
from pathlib import Path

import shapely
from shapely.geometry import shape

WEST, SOUTH, EAST, NORTH = -12, 34.5, 32, 65
OUTPUT = Path(__file__).parent.parent / "src" / "data" / "europe.json"

features = json.loads(Path(sys.argv[1]).read_text())["features"]
countries = [shape(feature["geometry"]) for feature in features]
# Simplifies neighbours together, so that no gaps open along their border.
countries = shapely.coverage_simplify(countries, 0.1)
land = [country.intersection(shapely.box(WEST, SOUTH, EAST, NORTH)) for country in countries]
pieces = [piece for piece in shapely.get_parts(land) if piece.geom_type == "Polygon" and piece.area > 0.04]
outlines = [[[round(x, 2), round(y, 2)] for x, y in piece.exterior.coords[:-1]] for piece in pieces]
OUTPUT.write_text(json.dumps(outlines, separators=(",", ":")) + "\n")
print(f"{len(outlines)} pieces, {sum(map(len, outlines))} points, {OUTPUT.stat().st_size / 1000:.0f} kB")
