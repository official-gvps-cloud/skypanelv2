"use client";

import { useEffect, useRef, useState } from "react";

import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import {
  getRegionCoords,
  yawToFaceLatLng,
} from "@/lib/regionCoordinates";
import {
  regionDisplayCountry,
  regionDisplayName,
} from "@/lib/regionMeta";
import { cn } from "@/lib/utils";

export interface GlobeRegion {
  id: string;
  label: string;
  country: string;
  displayLabel?: string;
  displayCountry?: string;
}

export interface GlobeLatencyEntry {
  loading?: boolean;
  latency?: number;
  error?: boolean;
}

type Vec3 = { x: number; y: number; z: number };

type DecorativeArc = {
  points: Vec3[];
  speed: number;
  phase: number;
};

type ProbeArc = {
  points: Vec3[];
  born: number;
  destId: string;
  fadedAt: number | null;
};

type ProjectedPin = {
  id: string;
  sx: number;
  sy: number;
  depth: number;
  label: string;
  country: string;
};

const POINT_COUNT = 1600;
const ARC_COUNT = 9;
const ARC_SAMPLES = 46;
const BASE_PITCH = -0.42;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const PIN_HIT_RADIUS = 16;
const PIN_HIT_RADIUS_SQ = PIN_HIT_RADIUS * PIN_HIT_RADIUS;
const YAW_LERP_SECONDS = 0.9;
const PROBE_FADE_MS = 520;
const PROBE_HEAD_MS = 900;
const PROBE_HEAD_SAMPLES = 7;

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function fibonacciSphere(count: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = i * GOLDEN_ANGLE;
    out.push({ x: Math.cos(theta) * r, y, z: Math.sin(theta) * r });
  }
  return out;
}

function randomUnit(): Vec3 {
  const y = 2 * Math.random() - 1;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = Math.random() * Math.PI * 2;
  return { x: Math.cos(theta) * r, y, z: Math.sin(theta) * r };
}

function buildArcs(count: number): DecorativeArc[] {
  const arcs: DecorativeArc[] = [];
  let attempts = 0;
  while (arcs.length < count && attempts++ < count * 12) {
    const a = randomUnit();
    const b = randomUnit();
    const dot = clamp(a.x * b.x + a.y * b.y + a.z * b.z, -1, 1);
    if (dot > 0.5 || dot < -0.95) continue;
    const angle = Math.acos(dot);
    const sin = Math.sin(angle);
    if (sin < 1e-6) continue;
    const points: Vec3[] = [];
    for (let i = 0; i < ARC_SAMPLES; i++) {
      const t = i / (ARC_SAMPLES - 1);
      const s0 = Math.sin((1 - t) * angle) / sin;
      const s1 = Math.sin(t * angle) / sin;
      const bulge = 1 + 0.16 * Math.sin(Math.PI * t);
      points.push({
        x: (a.x * s0 + b.x * s1) * bulge,
        y: (a.y * s0 + b.y * s1) * bulge,
        z: (a.z * s0 + b.z * s1) * bulge,
      });
    }
    arcs.push({
      points,
      speed: 0.12 + 0.18 * Math.random(),
      phase: Math.random(),
    });
  }
  return arcs;
}

function latLngToUnit(lat: number, lng: number): Vec3 {
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  return {
    x: cosLat * Math.cos(lngRad),
    y: Math.sin(latRad),
    z: cosLat * Math.sin(lngRad),
  };
}

function greatCircle(a: Vec3, b: Vec3, samples: number): Vec3[] {
  const dot = clamp(a.x * b.x + a.y * b.y + a.z * b.z, -1, 1);
  const angle = Math.acos(dot);
  const sin = Math.sin(angle);
  if (sin < 1e-6) return [a, b];
  const points: Vec3[] = [];
  for (let i = 0; i < samples; i++) {
    const t = i / (samples - 1);
    const s0 = Math.sin((1 - t) * angle) / sin;
    const s1 = Math.sin(t * angle) / sin;
    const bulge = 1 + 0.12 * Math.sin(Math.PI * t);
    points.push({
      x: (a.x * s0 + b.x * s1) * bulge,
      y: (a.y * s0 + b.y * s1) * bulge,
      z: (a.z * s0 + b.z * s1) * bulge,
    });
  }
  return points;
}

function pickProbeOriginId(
  destId: string,
  prevCompletedId: string | null,
  selectedId: string | null,
  lastSeenProbingId: string | null,
): string | null {
  for (const id of [prevCompletedId, selectedId, lastSeenProbingId]) {
    if (!id || id === destId) continue;
    if (!getRegionCoords(id)) continue;
    return id;
  }
  return null;
}

function shortestYawDelta(from: number, to: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function latencyAlpha(ms: number | undefined): number {
  if (ms === undefined) return 0.5;
  return clamp(1 - ms / 380, 0.38, 1);
}

export interface RegionGlobeCanvasProps {
  regions: GlobeRegion[];
  reduced?: boolean;
  interactive?: boolean;
  selectedId?: string | null;
  recommendedId?: string | null;
  latencyById?: Record<string, GlobeLatencyEntry>;
  probingIds?: string[];
  lastCompletedId?: string | null;
  hoveredId?: string | null;
  targetLatLng?: { lat: number; lng: number } | null;
  onSelect?: (regionId: string) => void;
  onHover?: (regionId: string | null) => void;
  /** `fit` keeps the full sphere (and pins) inside the box. Home hero stays `hero`. */
  size?: "hero" | "fit";
  className?: string;
}

export function RegionGlobeCanvas({
  regions,
  reduced: reducedProp,
  interactive = false,
  selectedId = null,
  recommendedId = null,
  latencyById,
  probingIds,
  lastCompletedId = null,
  hoveredId = null,
  targetLatLng = null,
  onSelect,
  onHover,
  size = "hero",
  className,
}: RegionGlobeCanvasProps) {
  const reducedHook = usePrefersReducedMotion();
  const reduced = reducedProp ?? reducedHook;

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pinsRef = useRef(regions);
  pinsRef.current = regions;
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const recommendedRef = useRef(recommendedId);
  recommendedRef.current = recommendedId;
  const latencyRef = useRef(latencyById);
  latencyRef.current = latencyById;
  const probingRef = useRef(probingIds);
  probingRef.current = probingIds;
  const lastCompletedRef = useRef(lastCompletedId);
  lastCompletedRef.current = lastCompletedId;
  const targetRef = useRef(targetLatLng);
  targetRef.current = targetLatLng;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onHoverRef = useRef(onHover);
  onHoverRef.current = onHover;
  const hoveredPropRef = useRef(hoveredId);
  hoveredPropRef.current = hoveredId;
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const [hovered, setHovered] = useState<{
    id: string;
    label: string;
    country: string;
  } | null>(null);
  const hoveredIdRef = useRef<string | null>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const labelPosRef = useRef({ x: 0, y: 0 });
  const projectedPinsRef = useRef<ProjectedPin[]>([]);
  const pointerLocalRef = useRef<{ x: number; y: number; inside: boolean }>({
    x: 0,
    y: 0,
    inside: false,
  });

  useEffect(() => {
    if (!hovered) return;
    const el = labelRef.current;
    if (!el) return;
    el.style.left = `${labelPosRef.current.x}px`;
    el.style.top = `${labelPosRef.current.y}px`;
  }, [hovered]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!wrap || !canvas || !ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const points = fibonacciSphere(POINT_COUNT);
    const arcs = buildArcs(ARC_COUNT);
    const probeArcs: ProbeArc[] = [];

    const mouse = { x: 0, y: 0 };
    const smooth = { x: 0, y: 0 };
    let width = 0;
    let height = 0;
    let cx = 0;
    let cy = 0;
    let radius = 0;
    let raf = 0;
    let running = false;
    let time = reduced ? 6 : 0;
    let yawAngle = reduced ? 6 * 0.08 : 0;
    let stroke = "rgb(255,255,255)";
    let pinCore = "rgb(255,255,255)";
    let isDark = false;

    let yawLerpFrom = 0;
    let yawLerpDelta = 0;
    let yawLerpT = 1;
    let lastTargetKey = "";
    let prevCompletedId: string | null = null;
    let lastSeenProbingId: string | null = null;
    const seenProbing = new Set<string>();

    const tmp = { sx: 0, sy: 0, depth: 0 };

    const placeLabel = (sx: number, sy: number) => {
      labelPosRef.current = { x: sx, y: sy };
      const el = labelRef.current;
      if (!el) return;
      el.style.left = `${sx}px`;
      el.style.top = `${sy}px`;
    };

    const clearHover = () => {
      if (hoveredIdRef.current !== null) {
        hoveredIdRef.current = null;
        setHovered(null);
        onHoverRef.current?.(null);
      }
    };

    const setHoverPin = (pin: ProjectedPin) => {
      placeLabel(pin.sx, pin.sy);
      if (hoveredIdRef.current === pin.id) return;
      hoveredIdRef.current = pin.id;
      setHovered({
        id: pin.id,
        label: pin.label,
        country: pin.country,
      });
      onHoverRef.current?.(pin.id);
    };

    const hitTest = (x: number, y: number): ProjectedPin | null => {
      const pins = projectedPinsRef.current;
      let best: ProjectedPin | null = null;
      let bestDist = PIN_HIT_RADIUS_SQ;
      for (const pin of pins) {
        const dx = pin.sx - x;
        const dy = pin.sy - y;
        const d2 = dx * dx + dy * dy;
        if (d2 > bestDist) continue;
        if (
          !best ||
          d2 < bestDist - 0.5 ||
          (Math.abs(d2 - bestDist) <= 0.5 && pin.depth > best.depth)
        ) {
          best = pin;
          bestDist = d2;
        }
      }
      return best;
    };

    const syncHoverFromPointer = () => {
      const { x, y, inside } = pointerLocalRef.current;
      if (!inside) {
        clearHover();
        wrap.style.cursor = "";
        return;
      }
      const best = hitTest(x, y);
      if (!best) {
        clearHover();
        wrap.style.cursor = "";
        return;
      }
      setHoverPin(best);
      if (interactiveRef.current) wrap.style.cursor = "pointer";
    };

    const readTheme = () => {
      isDark = document.documentElement.classList.contains("dark");
      const probe = document.createElement("span");
      probe.style.cssText =
        "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
      wrap.appendChild(probe);
      probe.style.color = "var(--primary)";
      const primary = getComputedStyle(probe).color;
      probe.style.color = "var(--primary-foreground)";
      const foreground = getComputedStyle(probe).color;
      wrap.removeChild(probe);
      if (primary) stroke = primary;

      pinCore = "rgb(255,255,255)";
      if (foreground && !isDark) {
        pinCore = foreground;
      } else if (foreground && isDark) {
        const nums = foreground.match(/[\d.]+/g);
        if (nums && nums.length >= 3) {
          const lum =
            (0.299 * +nums[0] + 0.587 * +nums[1] + 0.114 * +nums[2]) / 255;
          pinCore = lum >= 0.45 ? foreground : "rgb(255,255,255)";
        }
      }
    };

    const project = (x: number, y: number, z: number, yaw: number, scale: number) => {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const xz = -x * sinY + z * cosY;
      const pitch = BASE_PITCH - 0.5 * smooth.y;
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);
      tmp.sx = cx + (x * cosY + z * sinY) * scale;
      tmp.sy = cy - (y * cosP - xz * sinP) * scale;
      tmp.depth = y * sinP + xz * cosP;
      return tmp;
    };

    const paint = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = stroke;
      ctx.strokeStyle = stroke;

      const yaw = yawAngle - smooth.x * 0.35;
      const scale = radius;
      const activeId = hoveredIdRef.current ?? hoveredPropRef.current;
      const selected = selectedRef.current;
      const recommended = recommendedRef.current;
      const nextProjected: ProjectedPin[] = [];

      const probing = new Set(probingRef.current ?? []);
      const decoMul = probing.size > 0 ? 0.28 : 1;

      const strokePath = (
        pts: Vec3[],
        from: number,
        to: number,
        pathScale: number,
      ) => {
        ctx.beginPath();
        let started = false;
        const end = Math.min(pts.length - 1, to);
        for (let pi = Math.max(0, from); pi <= end; pi++) {
          const p = pts[pi];
          const pr = project(p.x, p.y, p.z, yaw, pathScale);
          if (pr.depth < -0.05) {
            started = false;
            continue;
          }
          if (!started) {
            ctx.moveTo(pr.sx, pr.sy);
            started = true;
          } else {
            ctx.lineTo(pr.sx, pr.sy);
          }
        }
        ctx.stroke();
      };

      for (const p of points) {
        const pr = project(p.x, p.y, p.z, yaw, scale);
        if (pr.depth < -0.15) continue;
        const alpha = clamp((pr.depth + 0.2) / 1.2, 0.08, 0.55);
        const size = 0.6 + clamp(pr.depth, 0, 1) * 1.1;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(pr.sx, pr.sy, size, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const arc of arcs) {
        const pulse = (Math.sin(time * arc.speed + arc.phase * Math.PI * 2) + 1) / 2;
        ctx.globalAlpha = ((isDark ? 0.12 : 0.18) + pulse * (isDark ? 0.28 : 0.32)) * decoMul;
        ctx.lineWidth = 1;
        strokePath(arc.points, 0, arc.points.length - 1, scale * 1.02);
      }

      const nowMs = performance.now();
      for (let i = probeArcs.length - 1; i >= 0; i--) {
        const arc = probeArcs[i];
        const live = probing.has(arc.destId);
        if (!live) {
          if (arc.fadedAt == null) arc.fadedAt = nowMs;
          if (nowMs - arc.fadedAt >= PROBE_FADE_MS) {
            probeArcs.splice(i, 1);
            continue;
          }
        }
        const fade = live
          ? 1
          : 1 - clamp((nowMs - (arc.fadedAt ?? nowMs)) / PROBE_FADE_MS, 0, 1);
        const last = arc.points.length - 1;
        ctx.lineWidth = 1.35;
        ctx.globalAlpha = 0.42 * fade;
        strokePath(arc.points, 0, last, scale * 1.03);

        const headT = ((nowMs - arc.born) / PROBE_HEAD_MS) % 1;
        const headAt = Math.floor(headT * last);
        ctx.lineWidth = 2.1;
        ctx.globalAlpha = 0.9 * fade;
        strokePath(
          arc.points,
          headAt,
          Math.min(last, headAt + PROBE_HEAD_SAMPLES),
          scale * 1.035,
        );
      }

      const latencyMap = latencyRef.current ?? {};
      const dimOthers = Boolean(selected);

      for (const region of pinsRef.current) {
        const coords = getRegionCoords(region.id);
        if (!coords) continue;
        const v = latLngToUnit(coords.lat, coords.lng);
        const pr = project(v.x, v.y, v.z, yaw, scale);
        if (pr.depth < -0.05) continue;

        const label = regionDisplayName(region);
        const country = regionDisplayCountry(region);
        nextProjected.push({
          id: region.id,
          sx: pr.sx,
          sy: pr.sy,
          depth: pr.depth,
          label,
          country,
        });

        const isHovered = activeId === region.id;
        const isSelected = selected === region.id;
        const isRecommended = recommended === region.id;
        const isProbing = probing.has(region.id);
        const entry = latencyMap[region.id];
        const pulseSpeed = isProbing ? 5.2 : 2.2;
        const pulse = 0.7 + 0.3 * Math.sin(time * pulseSpeed + pr.sx * 0.01);
        const depthFade = clamp((pr.depth + 0.1) / 1.1, 0.45, 1);
        const emphasis = isSelected || isHovered || isRecommended;
        const haloBoost = isSelected ? 1.55 : isHovered || isRecommended ? 1.35 : 1;
        const glowBoost = emphasis ? 1.25 : 1;
        const intensity = latencyAlpha(entry?.latency);
        const dim = dimOthers && !emphasis ? 0.35 : 1;

        ctx.fillStyle = stroke;
        ctx.globalAlpha = (emphasis ? 0.55 : 0.28 + intensity * 0.25) * depthFade * dim;
        ctx.beginPath();
        ctx.arc(pr.sx, pr.sy, 12 * pulse * haloBoost, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = (emphasis ? 0.75 : 0.45 + intensity * 0.25) * depthFade * dim;
        ctx.beginPath();
        ctx.arc(pr.sx, pr.sy, 6.5 * pulse * glowBoost, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = pinCore;
        ctx.globalAlpha = 0.95 * depthFade * dim;
        ctx.beginPath();
        ctx.arc(pr.sx, pr.sy, (isSelected ? 5 : isHovered ? 4.4 : 3.6) * pulse, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = stroke;
        ctx.lineWidth = isSelected ? 2 : isHovered ? 1.75 : 1.25;
        ctx.globalAlpha =
          (0.35 + 0.4 * pulse + (emphasis ? 0.25 : 0)) * depthFade * dim;
        ctx.beginPath();
        ctx.arc(pr.sx, pr.sy, 9.5 * pulse * haloBoost, 0, Math.PI * 2);
        ctx.stroke();
      }

      projectedPinsRef.current = nextProjected;

      const labelId = hoveredIdRef.current ?? hoveredPropRef.current;
      if (labelId) {
        const live = nextProjected.find((p) => p.id === labelId);
        if (live) {
          placeLabel(live.sx, live.sy);
        } else if (hoveredIdRef.current) {
          clearHover();
        }
      }

      ctx.globalAlpha = 1;
      ctx.fillStyle = stroke;
      ctx.strokeStyle = stroke;
    };

    const resize = () => {
      readTheme();
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      if (w !== width || h !== height) {
        width = w;
        height = h;
        cx = w / 2;
        if (sizeRef.current === "fit") {
          const pad = 28;
          radius = Math.min(0.3 * w, 0.38 * h, w / 2 - pad, h / 2 - pad);
          cy = h / 2;
        } else {
          radius = Math.min(0.46 * w, 0.62 * h);
          cy = Math.max(0.42 * h, radius + 8);
        }
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      if (!running) paint();
    };

    const maybeStartYawLerp = () => {
      const target = targetRef.current;
      const key = target ? `${target.lat.toFixed(3)},${target.lng.toFixed(3)}` : "";
      if (key === lastTargetKey) return;
      lastTargetKey = key;
      if (!target || reduced) return;
      const to = yawToFaceLatLng(target.lat, target.lng);
      yawLerpFrom = yawAngle;
      yawLerpDelta = shortestYawDelta(yawAngle, to);
      yawLerpT = 0;
    };

    const clearProbeTrail = () => {
      probeArcs.length = 0;
      seenProbing.clear();
      prevCompletedId = null;
      lastSeenProbingId = null;
    };

    const maybeSpawnProbeArcs = () => {
      const completedId = lastCompletedRef.current;
      const probingIds = probingRef.current ?? [];

      if (!completedId && probingIds.length === 0) {
        if (seenProbing.size > 0 || probeArcs.length > 0 || prevCompletedId) {
          clearProbeTrail();
        }
        return;
      }

      if (completedId && completedId !== prevCompletedId) {
        prevCompletedId = completedId;
      }

      for (const id of [...seenProbing]) {
        if (!probingIds.includes(id)) seenProbing.delete(id);
      }
      if (lastSeenProbingId && !seenProbing.has(lastSeenProbingId)) {
        lastSeenProbingId = null;
      }

      if (reduced) return;

      for (const destId of probingIds) {
        if (seenProbing.has(destId)) continue;
        seenProbing.add(destId);
        const destCoords = getRegionCoords(destId);
        if (!destCoords) {
          lastSeenProbingId = destId;
          continue;
        }
        const originId = pickProbeOriginId(
          destId,
          prevCompletedId,
          selectedRef.current,
          lastSeenProbingId,
        );
        lastSeenProbingId = destId;
        if (!originId) continue;
        const originCoords = getRegionCoords(originId);
        if (!originCoords) continue;
        probeArcs.push({
          points: greatCircle(
            latLngToUnit(originCoords.lat, originCoords.lng),
            latLngToUnit(destCoords.lat, destCoords.lng),
            36,
          ),
          born: performance.now(),
          destId,
          fadedAt: null,
        });
      }
    };

    const tick = () => {
      maybeStartYawLerp();
      maybeSpawnProbeArcs();

      if (!reduced) {
        time += 0.016;
        if (yawLerpT < 1) {
          yawLerpT = Math.min(1, yawLerpT + 0.016 / YAW_LERP_SECONDS);
          const eased = 1 - (1 - yawLerpT) ** 3;
          yawAngle = yawLerpFrom + yawLerpDelta * eased;
        } else {
          const yawSpeed =
            hoveredIdRef.current ||
            hoveredPropRef.current ||
            selectedRef.current
              ? 0.035
              : 0.08;
          yawAngle += 0.016 * yawSpeed;
        }
      }
      smooth.x += (mouse.x - smooth.x) * 0.05;
      smooth.y += (mouse.y - smooth.y) * 0.05;
      paint();
      raf = requestAnimationFrame(tick);
    };

    const start = () => {
      if (running || reduced) return;
      running = true;
      raf = requestAnimationFrame(tick);
    };

    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const onMove = (e: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      const inside =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      if (!inside) {
        mouse.x = 0;
        mouse.y = 0;
        pointerLocalRef.current = { x: 0, y: 0, inside: false };
        clearHover();
        wrap.style.cursor = "";
        return;
      }
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      pointerLocalRef.current = { x: localX, y: localY, inside: true };
      mouse.x = (localX / rect.width) * 2 - 1;
      mouse.y = (localY / rect.height) * 2 - 1;
      syncHoverFromPointer();
      if (reduced && !running) paint();
    };

    const onLeave = () => {
      mouse.x = 0;
      mouse.y = 0;
      pointerLocalRef.current = { x: 0, y: 0, inside: false };
      clearHover();
      wrap.style.cursor = "";
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!interactiveRef.current) return;
      const rect = wrap.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const hit = hitTest(localX, localY);
      if (hit) onSelectRef.current?.(hit.id);
    };

    resize();
    paint();

    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const io = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        if (!reduced) start();
        else paint();
      } else {
        stop();
        onLeave();
      }
    });
    io.observe(wrap);

    const mo = new MutationObserver(() => {
      readTheme();
      if (!running) paint();
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    const themeStyle = document.getElementById("skypanelv2-theme-style");
    if (themeStyle) {
      mo.observe(themeStyle, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("blur", onLeave);
    wrap.addEventListener("pointerdown", onPointerDown);

    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("blur", onLeave);
      wrap.removeEventListener("pointerdown", onPointerDown);
    };
  }, [reduced, size]);

  const countryLine =
    hovered?.country &&
    hovered.country.toLowerCase() !== hovered.label.toLowerCase()
      ? hovered.country
      : null;

  return (
    <div
      ref={wrapRef}
      className={cn("absolute inset-0 text-primary", className)}
    >
      <canvas ref={canvasRef} className="size-full" aria-hidden />
      {hovered && (
        <div
          ref={labelRef}
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+14px)]"
        >
          <div className="bg-popover px-2.5 py-1.5 shadow-md ring-1 ring-foreground/10">
            <p className="text-xs font-medium text-popover-foreground whitespace-nowrap">
              {hovered.label}
            </p>
            {countryLine && (
              <p className="mt-0.5 font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase whitespace-nowrap">
                {countryLine}
              </p>
            )}
          </div>
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {hovered
          ? countryLine
            ? `${hovered.label}, ${countryLine}`
            : hovered.label
          : ""}
      </span>
    </div>
  );
}

export default RegionGlobeCanvas;
