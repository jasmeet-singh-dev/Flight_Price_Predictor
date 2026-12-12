import { useEffect, useRef, useState } from "react";

/** Airports and routes in 3D. three.js loads after the page; where it cannot run, the place stays empty. */
export function RouteMap() {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let left = false;
    import("../scenes/routes")
      .then(({ show }) => {
        if (!left && box.current) stop = show(box.current);
      })
      .catch(() => setFailed(true));
    return () => {
      left = true;
      stop?.();
    };
  }, []);

  if (failed) return null;
  return (
    <div
      ref={box}
      className="route-map"
      role="img"
      aria-label="Map of the European airports in the data, with planes on some of the routes"
    />
  );
}
