import type { ReactNode } from "react";

interface TileProps {
  title: string;
  note?: ReactNode;
  /** Two columns. */
  wide?: boolean;
  /** All columns. */
  full?: boolean;
  children: ReactNode;
}

/** One box of a dashboard. */
export function Tile({ title, note, wide = false, full = false, children }: TileProps) {
  return (
    <section className={`tile${wide ? " wide" : ""}${full ? " full" : ""}`} aria-label={title}>
      <h2>{title}</h2>
      {note && <p className="muted">{note}</p>}
      {children}
    </section>
  );
}

/** The row of large numbers above the charts. */
export function Numbers({ items }: { items: { label: string; value: string; detail: string }[] }) {
  return (
    <dl className="numbers">
      {items.map((i) => (
        <div key={i.label}>
          <dt>{i.label}</dt>
          <dd>
            <strong>{i.value}</strong> <small>{i.detail}</small>
          </dd>
        </div>
      ))}
    </dl>
  );
}
