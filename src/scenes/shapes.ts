import { BufferGeometry, CanvasTexture, Float32BufferAttribute } from "three";

export const geometryOf = (positions: ArrayLike<number>) =>
  new BufferGeometry().setAttribute("position", new Float32BufferAttribute(Array.from(positions), 3));

/** A white disc, or a soft glow, for points and sprites. */
export function disc(glow = false): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d")!;
  const fill = context.createRadialGradient(32, 32, 0, 32, 32, 31);
  fill.addColorStop(0, "#fff");
  fill.addColorStop(glow ? 0.15 : 0.9, "#fff");
  if (glow) fill.addColorStop(0.35, "rgba(255,255,255,0.3)");
  fill.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = fill;
  context.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}
