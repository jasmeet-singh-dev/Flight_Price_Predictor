const W = 320;
const H = 150;
const TOP = 18;
const BOTTOM = 22;

interface Props {
  names: string[];
  /** Short names under the columns. */
  short: string[];
  /** `null` leaves a gap. */
  values: (number | null)[];
  label: string;
  format: (value: number) => string;
  /** The chosen column. Without one, the lowest and highest get a number. */
  chosen?: number | undefined;
  /** Half the height of the chart, for values above and below zero. */
  scale?: number;
}

/** Small column chart. Values below zero go down from the middle, in another colour. */
export function Columns({ names, short, values, label, format, chosen, scale }: Props) {
  const known = values.filter((v) => v !== null);
  const lowest = Math.min(...known);
  const highest = Math.max(...known);
  const top = scale ?? highest;
  const bottom = scale === undefined ? 0 : -scale;
  const y = (v: number) => TOP + ((top - v) / (top - bottom)) * (H - TOP * (scale ? 2 : 1) - BOTTOM);
  const width = W / values.length;
  const numbered = (v: number, i: number) => (chosen === undefined ? v === lowest || v === highest : i === chosen);
  const describe = (i: number) => (values[i] === null ? "no flights" : format(values[i]!));
  const colour = (v: number, i: number) => {
    if (scale) return v > 0 ? "more" : "less";
    return i === chosen ? "chosen" : "other";
  };
  return (
    <svg
      className="columns"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`${label}: ${names.map((n, i) => `${n} ${describe(i)}`).join(", ")}`}
    >
      {values.map((v, i) => {
        const x = i * width + width * 0.15;
        return (
          <g key={names[i]}>
            <title>{`${names[i]}: ${describe(i)}`}</title>
            <rect className="target" x={i * width} y="0" width={width} height={H} />
            {v !== null && (
              <rect
                className={colour(v, i)}
                x={x}
                width={width * 0.7}
                y={Math.min(y(v), y(0))}
                height={Math.max(Math.abs(y(v) - y(0)), 1)}
                rx="2"
              />
            )}
            {v !== null && numbered(v, i) && (
              <text
                className="value"
                x={Math.min(Math.max(x + width * 0.35, 16), W - 16)}
                y={v < 0 ? y(v) + 13 : y(v) - 5}
              >
                {format(v)}
              </text>
            )}
            <text x={x + width * 0.35} y={H - 5}>
              {short[i]}
            </text>
          </g>
        );
      })}
      <line x1="0" x2={W} y1={y(0)} y2={y(0)} />
    </svg>
  );
}
