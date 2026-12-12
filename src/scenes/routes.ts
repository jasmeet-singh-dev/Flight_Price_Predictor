import {
  CatmullRomCurve3,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Line,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Shape,
  SphereGeometry,
  Vector2,
  Vector3,
} from "three";

import europeanLand from "../data/europe.json";
import { AIRPORTS, ORIGINS } from "../lib/fares";
import { geometryOf } from "./shapes";
import { createStage } from "./stage";

/** Cities with a name on the map; more would overlap. */
const NAMED = ["LIS", "MAD", "DUB", "LHR", "FRA", "CPH", "HEL", "WAW", "ATH", "OTP"];
const PER_AIRPORT = 3;
const LAND_HEIGHT = 0.07;
/** A paper plane that flies towards +z: two wings, and the fold between them. */
const PLANE = [
  0, 0, 0.07, -0.045, 0.012, -0.04, 0, 0, -0.025, 0, 0, 0.07, 0.045, 0.012, -0.04, 0, 0, -0.025, 0, 0, 0.07, 0, 0,
  -0.03, 0, -0.022, -0.035,
];

/** A flat map of Europe, 1 unit for 10 degrees of latitude. The longitude is squeezed as at 50° north. */
const flat = (longitude: number, latitude: number) => new Vector2((longitude - 9) * 0.064, (latitude - 50) * 0.1);
const place = (code: string) => {
  const [, latitude, longitude] = AIRPORTS[code]!;
  const { x, y } = flat(longitude, latitude);
  return new Vector3(x, 0, -y);
};

export function show(box: HTMLElement): () => void {
  const stage = createStage(box, 30);
  const { scene, camera, color } = stage;
  const map = new Group();
  scene.add(map);

  const outlines = (europeanLand as [number, number][][]).map((points) =>
    points.map(([longitude, latitude]) => flat(longitude, latitude)),
  );
  const ground = new MeshBasicMaterial();
  const sides = new MeshBasicMaterial();
  const border = new LineBasicMaterial();
  const land = new ExtrudeGeometry(
    outlines.map((points) => new Shape(points)),
    { depth: LAND_HEIGHT, bevelEnabled: false },
  );
  // Shapes are drawn upright. This lays them down, with the top just below the airports.
  land.rotateX(-Math.PI / 2).translate(0, -LAND_HEIGHT - 0.004, 0);
  map.add(new Mesh(land, [ground, sides]));
  for (const points of outlines)
    map.add(new LineLoop(geometryOf(points.flatMap(({ x, y }) => [x, -0.002, -y])), border));

  const europe = Object.keys(AIRPORTS).filter((code) => AIRPORTS[code]![2] > -15);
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
    const to = (ORIGINS[from] ?? []).filter((code) => europe.includes(code));
    return to.filter((_, i) => i % Math.ceil(to.length / PER_AIRPORT) === 0).map((code) => [from, code] as const);
  });
  const path = new LineBasicMaterial({ transparent: true, opacity: 0.45 });
  const flights = routes.map(([from, to], i) => {
    const start = place(from);
    const end = place(to);
    const middle = start.clone().lerp(end, 0.5);
    const distance = start.distanceTo(end);
    middle.y = distance * 0.32;
    const between = (point: Vector3) =>
      point
        .clone()
        .lerp(middle, 0.5)
        .setY(middle.y * 0.78);
    const curve = new CatmullRomCurve3([start, between(start), middle, between(end), end]);
    map.add(new Line(geometryOf(curve.getPoints(40).flatMap((p) => p.toArray())), path));
    return { curve, distance, delay: (i * 0.618) % 1 };
  });
  const planes = new InstancedMesh(
    geometryOf(PLANE),
    new MeshBasicMaterial({ side: DoubleSide }),
    Math.ceil(flights.length / 2),
  );
  planes.geometry.scale(0.75, 0.75, 0.75);
  planes.frustumCulled = false;
  map.add(planes);

  const labels = NAMED.filter((code) => AIRPORTS[code]).map((code) => {
    const element = document.createElement("span");
    element.textContent = AIRPORTS[code]![0].split(" ")[0]!;
    element.setAttribute("aria-hidden", "true");
    box.append(element);
    return { element, at: place(code) };
  });

  stage.onTheme(() => {
    ground.color.copy(color("land"));
    sides.color.copy(color("land-side"));
    border.color.copy(color("land-line"));
    pins.material.color.copy(color("text"));
    path.color.copy(color("accent"));
    planes.material.color.copy(color("warm"));
  });

  const projected = new Vector3();
  stage.start((seconds) => {
    const time = stage.still ? 3 : seconds;
    flights
      .filter((_, i) => i % 2 === 0)
      .forEach(({ curve, distance, delay }, i) => {
        const along = ((time * 0.12) / Math.max(distance, 0.4) + delay) % 1;
        helper.position.copy(curve.getPointAt(along));
        helper.lookAt(curve.getTangentAt(along).add(helper.position));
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
      const left = ((projected.x + 1) / 2) * box.clientWidth;
      const top = ((1 - projected.y) / 2) * box.clientHeight;
      element.style.transform = `translate(${left}px, ${top}px) translate(-50%, 35%)`;
    }
  });
  return stage.stop;
}
