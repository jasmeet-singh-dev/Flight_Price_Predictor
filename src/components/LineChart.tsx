import { type PointerEvent, useState } from "react";

import { CHECKS } from "../lib/fares";

const H = 250;
const LEFT = 56;
const RIGHT = 16;
const TOP = 14;
const BOTTOM = 46;
const TICKS = [87, 59, 31, 14, 7, 1];

interface Line {
  name: string;
  /** One value for each day in `days`. */
  values: number[];
}

interface Props {
  lines: Line[];
  days?: number[];
  label: string;
  format: (value: number) => string;
  marker?: { days: number; text: string };
  /** Starts the axis at zero. */
  zero?: boolean;
}

/** Lines over the days before departure, which run from left to right towards the flight. */
export function LineChart({ lines, days = CHECKS, label, format, marker, zero = false }: Props) {
  const [at, setAt] = useState<number | null>(null);
  // The drawing scales with the page. A narrower one keeps the labels readable on a phone.
  const W = window.matchMedia?.("(max-width: 30rem)").matches ? 380 : 720;
  const top = Math.max(...lines.flatMap((l) => l.values)) * 1.05;
  const bottom = zero ? 0 : Math.min(...lines.flatMap((l) => l.values)) * 0.9;
  const step = niceStep((top - bottom) / 4);
  const levels = Array.from({ length: 8 }, (_, i) => (Math.ceil(bottom / step) + i) * step).filter((v) => v <= top);
  const last = days.at(-1)!;
  const x = (d: number) => LEFT + ((last - d) / (last - 1)) * (W - LEFT - RIGHT);
  const y = (v: number) => TOP + ((top - v) / (top - bottom)) * (H - TOP - BOTTOM);

  const follow = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const place = ((e.clientX - box.left) / box.width) * W;
    setAt(days.reduce((best, d, i) => (Math.abs(x(d) - place) < Math.abs(x(days[best]!) - place) ? i : best), 0));
  };

  return (
    <div className="line-chart">
      {lines.length > 1 && (
        <ul className="legend">
          {lines.map((l) => (
            <li key={l.name}>{l.name}</li>
          ))}
        </ul>
      )}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        onPointerMove={follow}
        onPointerDown={follow}
        onPointerLeave={() => setAt(null)}
      >
        {levels.map((v) => (
          <g key={v}>
            <line className="grid" x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} />
            <text x={LEFT - 8} y={y(v) + 4} textAnchor="end">
              {format(v)}
            </text>
          </g>
        ))}
        {TICKS.filter((d) => d <= last).map((d) => (
          <text key={d} x={x(d)} y={H - 24} textAnchor={d === 1 ? "end" : "middle"}>
            {d}
          </text>
        ))}
        <text x={(LEFT + W - RIGHT) / 2} y={H - 5} textAnchor="middle">
          days before departure
        </text>
        {marker && (
          <g>
            <line className="marker" x1={x(marker.days)} x2={x(marker.days)} y1={TOP} y2={H - BOTTOM} />
            <text
              x={x(marker.days) + (marker.days > last / 4 ? 6 : -6)}
              y={TOP + 10}
              textAnchor={marker.days > last / 4 ? "start" : "end"}
            >
              {marker.text}
            </text>
          </g>
        )}
        {lines.map((l, i) => (
          <polyline
            key={l.name}
            className={`line-${i}`}
            points={l.values.map((v, j) => `${x(days[j]!)},${y(v)}`).join(" ")}
          />
        ))}
        {at !== null && <line className="cross" x1={x(days[at]!)} x2={x(days[at]!)} y1={TOP} y2={H - BOTTOM} />}
        {at !== null &&
          lines.map((l, i) => (
            <circle key={l.name} className={`line-${i}`} cx={x(days[at]!)} cy={y(l.values[at]!)} r="5" />
          ))}
      </svg>
      {at !== null && (
        <p
          className="tip"
          style={{ left: `${(x(days[at]!) / W) * 100}%` }}
          data-side={days[at]! < last / 2 ? "left" : "right"}
        >
          {days[at]} {days[at] === 1 ? "day" : "days"} before
          {lines.map((l) => (
            <span key={l.name}>
              {lines.length > 1 && `${l.name}: `}
              <strong>{format(l.values[at]!)}</strong>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function niceStep(rough: number): number {
  const size = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 2.5, 5].find((n) => n * size >= rough) ?? 10) * size;
}
