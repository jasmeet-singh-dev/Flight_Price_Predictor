import { CatmullRomCurve3, Group, InstancedMesh, Line, LineBasicMaterial, MeshBasicMaterial, Object3D, SphereGeometry, Vector3 } from "three";

import report from "../data/report.json";
import { geometryOf } from "./shapes";
import { createStage } from "./stage";

const airports = report.airports as unknown as Record<string, [string, number, number]>;
const origins = report.origins as Record<string, string[]>;
/** Cities with a name on the map; more would overlap. */
const NAMED = ["LIS", "MAD", "DUB", "LHR", "FRA", "CPH", "HEL", "WAW", "ATH", "OTP"];
const PER_AIRPORT = 3;

/** A flat map of Europe, 1 unit for 10 degrees of latitude. The longitude is squeezed as at 50° north. */
const place = (code: string) => {
  const [, latitude, longitude] = airports[code]!;
  return new Vector3((longitude - 9) * 0.064, 0, -(latitude - 50) * 0.1);
};

export function show(box: HTMLElement): () => void {
  const stage = createStage(box, 30);
  const { scene, camera, color } = stage;
  const map = new Group();
  scene.add(map);

  const europe = Object.keys(airports).filter((code) => airports[code]![2] > -15);
  const pins = new InstancedMesh(new SphereGeometry(0.028, 16, 12), new MeshBasicMaterial(), europe.length);
  const helper = new Object3D();
  europe.forEach((code, i) => {
    helper.position.copy(place(code));
    helper.updateMatrix();
    pins.setMatrixAt(i, helper.matrix);
  });
  map.add(pins);

  // The same routes on every visit, spread over each airport's list.
  const routes = europe.flatMap((from) => {
    const to = (origins[from] ?? []).filter((code) => europe.includes(code));
    return to.filter((_, i) => i % Math.ceil(to.length / PER_AIRPORT) === 0).map((code) => [from, code] as const);
  });
  const path = new LineBasicMaterial({ transparent: true, opacity: 0.35 });
  const flights = routes.map(([from, to], i) => {
    const start = place(from), end = place(to), middle = start.clone().lerp(end, 0.5);
    const distance = start.distanceTo(end);
    middle.y = distance * 0.32;
    const curve = new CatmullRomCurve3([start, start.clone().lerp(middle, 0.5).setY(middle.y * 0.78), middle, end.clone().lerp(middle, 0.5).setY(middle.y * 0.78), end]);
    map.add(new Line(geometryOf(curve.getPoints(40).flatMap((p) => p.toArray())), path));
    return { curve, distance, delay: (i * 0.618) % 1 };
  });
  const planes = new InstancedMesh(new SphereGeometry(0.022, 10, 8), new MeshBasicMaterial(), Math.ceil(flights.length / 2));
  planes.frustumCulled = false;
  map.add(planes);

  const labels = NAMED.filter((code) => airports[code]).map((code) => {
    const element = document.createElement("span");
    element.textContent = airports[code]![0].split(" ")[0]!;
    element.setAttribute("aria-hidden", "true");
    box.append(element);
    return { element, at: place(code) };
  });

  stage.onTheme(() => {
    pins.material.color.copy(color("text"));
    path.color.copy(color("accent"));
    planes.material.color.copy(color("warm"));
  });

  const projected = new Vector3();
  stage.start((_, total) => {
    const time = stage.still ? 3 : total;
    flights.filter((_, i) => i % 2 === 0).forEach(({ curve, distance, delay }, i) => {
      helper.position.copy(curve.getPointAt((time * 0.12 / Math.max(distance, 0.4) + delay) % 1));
      helper.updateMatrix();
      planes.setMatrixAt(i, helper.matrix);
    });
    planes.instanceMatrix.needsUpdate = true;
    map.rotation.y = -0.12 + Math.sin(time * 0.12) * 0.1;
    const distance = Math.max(6.1, 6.9 / camera.aspect);
    camera.position.set(0, distance * 0.78, distance * 0.62);
    camera.lookAt(0, 0, -0.05);
    camera.updateMatrixWorld();
    map.updateMatrixWorld();
    for (const { element, at } of labels) {
      projected.copy(at).applyMatrix4(map.matrixWorld).project(camera);
      element.style.transform = `translate(${((projected.x + 1) / 2) * box.clientWidth}px, ${((1 - projected.y) / 2) * box.clientHeight}px) translate(-50%, 35%)`;
    }
  });
  return stage.stop;
}
