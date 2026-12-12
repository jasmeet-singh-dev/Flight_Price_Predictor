import { Color, PerspectiveCamera, Scene, WebGLRenderer } from "three";

/** What every 3D scene needs: a canvas that fills its box, theme colours, and drawing only while it can be seen. */
export function createStage(box: HTMLElement, fov = 34) {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  const canvas = renderer.domElement;
  canvas.setAttribute("aria-hidden", "true");
  box.append(canvas);
  const scene = new Scene();
  const camera = new PerspectiveCamera(fov, 1, 0.1, 50);
  const cleanups: (() => void)[] = [];

  // The browser works out the colour, so light and dark mode are only in the CSS.
  const probe = document.createElement("i");
  probe.hidden = true;
  box.append(probe);
  const color = (name: string) => {
    probe.style.color = `var(--${name})`;
    return new Color(getComputedStyle(probe).color);
  };

  const sizes = new ResizeObserver(() => {
    if (!box.clientWidth || !box.clientHeight) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(box.clientWidth, box.clientHeight);
    camera.aspect = box.clientWidth / box.clientHeight;
    camera.updateProjectionMatrix();
  });
  sizes.observe(box);

  return {
    scene, camera, renderer, canvas, color,
    still: matchMedia("(prefers-reduced-motion: reduce)").matches,
    /** Runs now and after every change between light and dark. */
    onTheme(apply: () => void) {
      apply();
      const theme = new MutationObserver(apply);
      theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
      cleanups.push(() => theme.disconnect());
    },
    /** `draw` gets the seconds since the last picture, at most a tenth, so nothing jumps after a pause. */
    start(draw: (seconds: number, total: number) => void) {
      let last = 0, total = 0;
      const loop = (now: number) => {
        const seconds = Math.min((now - last) / 1000, 0.1);
        last = now;
        total += seconds;
        draw(seconds, total);
        renderer.render(scene, camera);
      };
      const visible = new IntersectionObserver(([entry]) => renderer.setAnimationLoop(entry!.isIntersecting ? loop : null));
      visible.observe(box);
      cleanups.push(() => visible.disconnect());
    },
    onStop: (cleanup: () => void) => void cleanups.push(cleanup),
    stop() {
      renderer.setAnimationLoop(null);
      sizes.disconnect();
      for (const cleanup of cleanups) cleanup();
      scene.traverse((thing) => {
        const { geometry, material } = thing as unknown as { geometry?: { dispose(): void }; material?: { dispose(): void; map?: { dispose(): void } | null } };
        geometry?.dispose();
        material?.map?.dispose();
        material?.dispose();
      });
      renderer.dispose();
      box.replaceChildren();
    },
  };
}
export type Stage = ReturnType<typeof createStage>;
