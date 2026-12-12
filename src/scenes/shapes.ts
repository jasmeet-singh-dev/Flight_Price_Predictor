import { BufferGeometry, Float32BufferAttribute } from "three";

export const geometryOf = (positions: ArrayLike<number>) =>
  new BufferGeometry().setAttribute("position", new Float32BufferAttribute(Array.from(positions), 3));
