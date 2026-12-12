import type { ReactNode } from "react";

/** One box of a dashboard. `wide` takes two columns. */
export function Tile({ title, note, wide = false, children }: { title: string; note?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <section className={wide ? "tile wide" : "tile"} aria-label={title}>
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
      {items.map((i) => <div key={i.label}><dt>{i.label}</dt><dd><strong>{i.value}</strong> <small>{i.detail}</small></dd></div>)}
    </dl>
  );
}
