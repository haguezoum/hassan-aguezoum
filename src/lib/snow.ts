/**
 * A small, dependency-free falling-snow effect for a full-screen canvas.
 *
 * Three layers of depth, gentle sway, cursor stirring and a thin layer of
 * snow that settles along the bottom of the viewport and slowly melts.
 * Everything runs in one canvas with `pointer-events: none`, so it never
 * intercepts clicks, scrolling or text selection.
 */

export interface SnowOptions {
  canvas: HTMLCanvasElement;
  /** Steady drift, -1 (left) to 1 (right). */
  wind?: number;
  /** Fall speed multiplier, 0.3 – 2. */
  speed?: number;
  /** Flake count multiplier, 0.1 – 3. */
  density?: number;
  /** Flake colour. */
  color?: string;
  /** Snow piles up along the bottom of the screen. */
  ground?: boolean;
  /** Frame cap, keeps the effect light on low-power devices. */
  maxFPS?: number;
}

export interface SnowHandle {
  start(): void;
  stop(): void;
  destroy(): void;
  isRunning(): boolean;
}

interface Flake {
  x: number;
  y: number;
  r: number;
  vy: number;
  depth: number;
  phase: number;
  sway: number;
  swaySpeed: number;
  alpha: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const noop = (): void => {};
const stoppedHandle: SnowHandle = {
  start: noop,
  stop: noop,
  destroy: noop,
  isRunning: () => false,
};

export function createSnow(options: SnowOptions): SnowHandle {
  const { canvas } = options;
  const ctx = canvas.getContext("2d");
  if (!ctx) return stoppedHandle;

  const wind = options.wind ?? 0.12;
  const speed = options.speed ?? 1;
  const density = options.density ?? 1;
  const color = options.color ?? "#ffffff";
  const ground = options.ground ?? true;
  const maxFPS = options.maxFPS ?? 60;

  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // If the visitor asked for less motion but still turns the snow on, keep it
  // sparse instead of refusing outright.
  const intensity = reduced ? 0.55 : 1;

  let width = 0;
  let height = 0;
  let flakes: Flake[] = [];
  let columns = new Float32Array(0);
  let colWidth = 10;

  let raf = 0;
  let running = false;
  let last = 0;
  let lastPointerX = 0;

  const pointer = { wind: 0 };

  const makeFlake = (initial: boolean): Flake => {
    const depth = Math.random();
    return {
      x: Math.random() * width,
      y: initial ? Math.random() * height : -12 - Math.random() * height * 0.3,
      r: 0.55 + depth * 1.5,
      vy: (14 + depth * 48) * speed,
      depth,
      phase: Math.random() * Math.PI * 2,
      sway: 5 + Math.random() * 15,
      swaySpeed: 0.5 + Math.random() * 1.1,
      alpha: 0.22 + depth * 0.62,
    };
  };

  const resize = (): void => {
    width = window.innerWidth;
    height = window.innerHeight;

    const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const target = clamp(
      Math.round(((width * height) / 9000) * density * intensity),
      36,
      260,
    );
    while (flakes.length < target) flakes.push(makeFlake(true));
    if (flakes.length > target) flakes.length = target;

    colWidth = 10;
    columns = new Float32Array(Math.ceil(width / colWidth) + 2);
    for (const flake of flakes) flake.x = clamp(flake.x, -20, width + 20);
  };

  const update = (dt: number, time: number): void => {
    pointer.wind *= Math.exp(-dt / 0.45);
    const breeze = wind * 42 + Math.sin(time * 0.25) * 8;

    for (const flake of flakes) {
      const sway = Math.cos(time * flake.swaySpeed + flake.phase) * flake.sway;
      flake.x +=
        (breeze + pointer.wind * 55) * flake.depth * dt + sway * dt;
      flake.y += flake.vy * dt;

      if (flake.x < -14) flake.x = width + 14;
      else if (flake.x > width + 14) flake.x = -14;

      if (ground) {
        const index = clamp(
          Math.floor(flake.x / colWidth),
          0,
          columns.length - 1,
        );
        const pile = columns[index] ?? 0;
        if (flake.y > height - pile) {
          columns[index] = Math.min(16, pile + flake.r * 0.55);
          Object.assign(flake, makeFlake(false));
          continue;
        }
      } else if (flake.y > height + 14) {
        Object.assign(flake, makeFlake(false));
      }
    }

    if (ground) {
      // Settled snow melts back to nothing over about a minute.
      const decay = Math.exp(-dt / 55);
      for (let index = 0; index < columns.length; index += 1) {
        const value = (columns[index] ?? 0) * decay;
        columns[index] = value < 0.06 ? 0 : value;
      }
    }
  };

  const drawGround = (): void => {
    let any = false;
    for (let index = 0; index < columns.length; index += 1) {
      if ((columns[index] ?? 0) > 0.15) {
        any = true;
        break;
      }
    }
    if (!any) return;

    ctx.beginPath();
    ctx.moveTo(-2, height + 2);
    ctx.lineTo(-2, height - (columns[0] ?? 0));
    for (let index = 1; index < columns.length; index += 1) {
      const prevX = (index - 1) * colWidth;
      const prevY = height - (columns[index - 1] ?? 0);
      const x = index * colWidth;
      const y = height - (columns[index] ?? 0);
      ctx.quadraticCurveTo(prevX, prevY, (prevX + x) / 2, (prevY + y) / 2);
    }
    ctx.lineTo(width + 2, height - (columns[columns.length - 1] ?? 0));
    ctx.lineTo(width + 2, height + 2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.5;
    ctx.fill();
    ctx.globalAlpha = 1;
  };

  const draw = (): void => {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = color;

    for (const flake of flakes) {
      // A soft halo on the close flakes sells the depth without a blur filter.
      if (flake.depth > 0.72) {
        ctx.globalAlpha = flake.alpha * 0.12;
        ctx.beginPath();
        ctx.arc(flake.x, flake.y, flake.r * 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = flake.alpha;
      ctx.beginPath();
      ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    if (ground) drawGround();
  };

  const frame = (now: number): void => {
    if (!running) return;
    raf = window.requestAnimationFrame(frame);

    if (!last) last = now;
    const elapsed = now - last;
    if (elapsed < 1000 / maxFPS) return;
    last = now;

    update(Math.min(elapsed, 100) / 1000, now / 1000);
    draw();
  };

  const onPointerMove = (event: PointerEvent): void => {
    const dx = event.clientX - lastPointerX;
    lastPointerX = event.clientX;
    pointer.wind = clamp(pointer.wind + dx * 0.32, -1.6, 1.6);

    // Brush nearby flakes out of the way so the cursor stirs the air.
    const radius = 90;
    const radiusSquared = radius * radius;
    for (const flake of flakes) {
      const offsetX = flake.x - event.clientX;
      const offsetY = flake.y - event.clientY;
      const distanceSquared = offsetX * offsetX + offsetY * offsetY;
      if (distanceSquared > radiusSquared || distanceSquared === 0) continue;
      const distance = Math.sqrt(distanceSquared);
      const push = (1 - distance / radius) * 14 * (0.5 + flake.depth);
      flake.x += (offsetX / distance) * push;
      flake.y += (offsetY / distance) * push * 0.6;
    }
  };

  const onVisibilityChange = (): void => {
    if (document.hidden) {
      window.cancelAnimationFrame(raf);
      raf = 0;
      return;
    }
    if (running && raf === 0) {
      last = 0;
      raf = window.requestAnimationFrame(frame);
    }
  };

  const start = (): void => {
    if (running) return;
    running = true;
    resize();
    last = 0;
    lastPointerX = width / 2;
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    raf = window.requestAnimationFrame(frame);
  };

  const stop = (): void => {
    if (!running) return;
    running = false;
    window.cancelAnimationFrame(raf);
    raf = 0;
    window.removeEventListener("resize", resize);
    window.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    ctx.clearRect(0, 0, width, height);
  };

  const destroy = (): void => {
    stop();
    flakes = [];
    columns = new Float32Array(0);
  };

  return { start, stop, destroy, isRunning: () => running };
}
