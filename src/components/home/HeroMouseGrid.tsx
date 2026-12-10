import { useEffect, useRef } from "react";

import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { cn } from "@/lib/utils";

const CELL = 26; // square cell size (px) — square geometry, no rounding
const PITCH = 34; // cell + gap
const RADIUS = 140; // cursor light-up radius (px)
const DECAY = 0.92; // per-frame trail decay
const BASE_ALPHA = 0.05; // always-on faint grid
const MAX_ALPHA = 0.55; // fully lit cell
const AMBIENT_MS = 1200; // idle pulse cadence

/**
 * HeroMouseGrid
 *
 * Mouse-reactive grid of square cells painted on a canvas behind the hero
 * art. Cells near the cursor light up in the theme `--primary` color and
 * fade out over a short trail; an occasional ambient pulse keeps the hero
 * from looking dead when idle. Extends the branded spotlight-grid motif
 * used by the auth shell panel.
 *
 * Performance: the rAF loop only runs while cells are lit, and pauses when
 * the tab is hidden or the hero is scrolled out of view. Under
 * `prefers-reduced-motion` only the static faint base grid is drawn.
 */
export function HeroMouseGrid({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const host = canvas.closest("section") ?? canvas.parentElement;

    let primary = resolvePrimary();
    let width = 0;
    let height = 0;
    let dpr = 1;
    let cols = 0;
    let rows = 0;
    let heat = new Float32Array(0);
    let raf = 0;
    let running = false;
    let inView = true;
    let pageVisible = !document.hidden;

    function resolvePrimary() {
      const raw = getComputedStyle(document.documentElement)
        .getPropertyValue("--primary")
        .trim();
      return raw || "hsl(0 0% 50%)";
    }

    function drawFrame() {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      let maxHeat = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          const h = heat[i];
          ctx.globalAlpha = BASE_ALPHA + h * (MAX_ALPHA - BASE_ALPHA);
          ctx.fillStyle = primary;
          ctx.fillRect(c * PITCH, r * PITCH, CELL, CELL);
          if (h > 0.01) {
            heat[i] = h * DECAY;
            if (heat[i] > maxHeat) maxHeat = heat[i];
          } else {
            heat[i] = 0;
          }
        }
      }
      ctx.globalAlpha = 1;
      return maxHeat;
    }

    function loop() {
      const maxHeat = drawFrame() ?? 0;
      if (maxHeat > 0.01 && inView && pageVisible) {
        raf = requestAnimationFrame(loop);
      } else {
        running = false;
      }
    }

    function wake() {
      if (reduced || running || !inView || !pageVisible) return;
      running = true;
      raf = requestAnimationFrame(loop);
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(width / PITCH) + 1;
      rows = Math.ceil(height / PITCH) + 1;
      heat = new Float32Array(cols * rows);
      drawFrame();
    }

    function onPointerMove(event: PointerEvent) {
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const c0 = Math.max(0, Math.floor((x - RADIUS) / PITCH));
      const c1 = Math.min(cols - 1, Math.ceil((x + RADIUS) / PITCH));
      const r0 = Math.max(0, Math.floor((y - RADIUS) / PITCH));
      const r1 = Math.min(rows - 1, Math.ceil((y + RADIUS) / PITCH));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const dx = c * PITCH + CELL / 2 - x;
          const dy = r * PITCH + CELL / 2 - y;
          const d = Math.hypot(dx, dy);
          if (d < RADIUS) {
            const v = 1 - d / RADIUS;
            const i = r * cols + c;
            if (v > heat[i]) heat[i] = v;
          }
        }
      }
      wake();
    }

    resize();

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);

    const intersectionObserver = new IntersectionObserver((entries) => {
      inView = entries[0]?.isIntersecting ?? true;
      if (!inView && running) {
        cancelAnimationFrame(raf);
        running = false;
      }
    });
    intersectionObserver.observe(canvas);

    const themeObserver = new MutationObserver(() => {
      primary = resolvePrimary();
      drawFrame();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme"],
    });

    const onVisibility = () => {
      pageVisible = !document.hidden;
      if (!pageVisible && running) {
        cancelAnimationFrame(raf);
        running = false;
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    let ambient: number | undefined;
    if (!reduced) {
      host?.addEventListener("pointermove", onPointerMove);
      ambient = window.setInterval(() => {
        if (!inView || !pageVisible || cols === 0) return;
        const i = Math.floor(Math.random() * cols * rows);
        if (heat[i] < 0.35) heat[i] = 0.35;
        wake();
      }, AMBIENT_MS);
    }

    return () => {
      cancelAnimationFrame(raf);
      running = false;
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      themeObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      if (ambient !== undefined) window.clearInterval(ambient);
      host?.removeEventListener("pointermove", onPointerMove);
    };
  }, [reduced]);

  return (
    <canvas
      ref={canvasRef}
      className={cn("pointer-events-none absolute inset-0 h-full w-full", className)}
      aria-hidden="true"
    />
  );
}

export default HeroMouseGrid;
