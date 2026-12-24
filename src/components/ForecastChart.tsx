"use client";

import { useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Forecast } from "@/lib/types";

// Hand-drawn SVG rather than a chart library: this is one small area chart on
// the most visited page, and the library was nearly half of that page's
// JavaScript. The SVG stretches to its box (viewBox 0..100 on both axes) and
// all text is HTML positioned by percentage, so nothing is measured in JS.

// "6:30 PM" -> "6:30p", matching the planner's hour labels.
function compactClock(clock: string): string {
  return clock.toLowerCase().replace(/\s?([ap])m/, "$1");
}

type Pt = { x: number; y: number };

// Monotone cubic through evenly spaced points: smooth, and it never overshoots
// a reading, so the curve can't show a time nobody predicted.
function smoothPath(pts: Pt[]): string {
  const dx = pts[1].x - pts[0].x;
  const slope = pts.slice(1).map((p, i) => (p.y - pts[i].y) / dx);
  const tan = pts.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === pts.length - 1) return slope[i - 1];
    const [a, b] = [slope[i - 1], slope[i]];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  const f = (n: number) => n.toFixed(2);
  let d = `M${f(pts[0].x)},${f(pts[0].y)}`;
  for (let i = 1; i < pts.length; i++) {
    const [p, q] = [pts[i - 1], pts[i]];
    d += `C${f(p.x + dx / 3)},${f(p.y + (tan[i - 1] * dx) / 3)},${f(q.x - dx / 3)},${f(q.y - (tan[i] * dx) / 3)},${f(q.x)},${f(q.y)}`;
  }
  return d;
}

function Curve({ pts, fill, strokeWidth }: { pts: Pt[]; fill: string; strokeWidth: number }) {
  const line = smoothPath(pts);
  return (
    <>
      <path d={`${line}L${pts[pts.length - 1].x},100L${pts[0].x},100Z`} fill={fill} />
      <path d={line} fill="none" stroke="#0284c7" strokeWidth={strokeWidth} vectorEffect="non-scaling-stroke" />
    </>
  );
}

export function ForecastChart({ forecast }: { forecast: Forecast }) {
  const [sel, setSel] = useState<number | null>(null);
  const data = forecast.points.flatMap((p) =>
    p.minutes == null ? [] : [{ at: p.at, clock: compactClock(p.clock), minutes: p.minutes }],
  );

  if (data.length < 2) return null;
  const mins = data.map((d) => d.minutes);
  const min = Math.min(...mins);
  const max = Math.max(...mins);
  const clear = forecast.freeFlow;
  const last = data.length - 1;
  const place = (lo: number, hi: number): Pt[] =>
    data.map((d, i) => ({ x: (i / last) * 100, y: ((hi - d.minutes) / (hi - lo)) * 100 }));

  // Nothing worth charting: say so in a line and keep a small sparkline.
  if (max - min < 3) {
    const pts = place(Math.min(min, clear ?? min) - 1, Math.max(max + 2, min + 8));
    return (
      <div>
        <p className="mt-1 text-[15px] font-medium text-slate-800 dark:text-slate-100">
          Steady at {min === max ? `${min}` : `${min} to ${max}`} min until {data[last].clock}.
        </p>
        <div className="mt-2 h-10 w-full p-1">
          <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="block h-full w-full overflow-visible">
            <Curve pts={pts} fill="#0ea5e91a" strokeWidth={2} />
          </svg>
        </div>
      </div>
    );
  }

  // A fixed minimum span (8 min) keeps a one-minute wobble from drawing as a cliff.
  const lo = Math.max(0, Math.floor(Math.min(min, clear ?? min) - 1));
  const hi = Math.max(max + 2, lo + 8);
  const pts = place(lo, hi);
  const yOf = (v: number) => ((hi - v) / (hi - lo)) * 100;
  const yStep = Math.ceil((hi - lo) / 3);
  const yTicks = Array.from({ length: Math.floor((hi - lo) / yStep) + 1 }, (_, i) => lo + i * yStep);
  // Five time labels at most, so they fit side by side on a phone.
  const xStep = Math.ceil(last / 4);
  const best = forecast.best ? data.findIndex((d) => d.at === forecast.best?.at) : -1;
  // A refresh can return fewer points than the one being inspected.
  const at = sel != null && sel <= last ? sel : null;

  const summary =
    `Drive time over the next 3 hours: ${data[0].minutes} minutes now, up to ${max}.` +
    (best >= 0 ? ` Quickest at ${data[best].clock}, ${data[best].minutes} minutes.` : "");

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setSel(Math.max(0, Math.min(last, Math.round(((e.clientX - box.left) / box.width) * last))));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight") setSel(at == null ? 0 : Math.min(last, at + 1));
    else if (e.key === "ArrowLeft") setSel(at == null ? last : Math.max(0, at - 1));
    else if (e.key === "Escape") setSel(null);
    else return;
    e.preventDefault();
  };

  const muted = "absolute text-[11px] leading-none text-slate-500 dark:text-slate-400";
  return (
    <div className="relative h-56 w-full">
      <div
        role="slider"
        tabIndex={0}
        aria-label={summary}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at ?? 0}
        aria-valuetext={`Leave ${data[at ?? 0].clock}: ${data[at ?? 0].minutes} min`}
        onPointerDown={pick}
        onPointerMove={pick}
        onPointerLeave={(e) => {
          // A finger lifting is not a mouse leaving: keep the tapped reading up.
          if (e.pointerType === "mouse") setSel(null);
        }}
        onKeyDown={onKey}
        onBlur={() => setSel(null)}
        className="absolute bottom-[30px] left-7 right-3.5 top-3 touch-pan-y"
      >
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="block h-full w-full overflow-visible">
          <defs>
            <linearGradient id="bw-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0ea5e9" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#0ea5e9" stopOpacity={0} />
            </linearGradient>
          </defs>
          <Curve pts={pts} fill="url(#bw-area)" strokeWidth={2.5} />
          {clear != null && (
            <line x1={0} x2={100} y1={yOf(clear)} y2={yOf(clear)} stroke="#94a3b8" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          )}
          {at != null && (
            <line x1={pts[at].x} x2={pts[at].x} y1={0} y2={100} stroke="#94a3b8" vectorEffect="non-scaling-stroke" />
          )}
        </svg>

        {yTicks.map((v) => (
          <span key={v} aria-hidden className={`${muted} right-full mr-2 -translate-y-1/2`} style={{ top: `${yOf(v)}%` }}>
            {v}m
          </span>
        ))}
        {data.map((d, i) =>
          i % xStep === 0 ? (
            <span key={d.at} aria-hidden className={`${muted} top-full mt-2 -translate-x-1/2 whitespace-nowrap`} style={{ left: `${pts[i].x}%` }}>
              {d.clock}
            </span>
          ) : null,
        )}
        {clear != null && (
          <span aria-hidden className={`${muted} right-1 -translate-y-full pb-1 text-[10px]`} style={{ top: `${yOf(clear)}%` }}>
            clear run
          </span>
        )}
        {best >= 0 && <Dot pt={pts[best]} className="h-3 w-3 bg-green-600" />}
        {at != null && (
          <>
            <Dot pt={pts[at]} className="h-2.5 w-2.5 bg-sky-600" />
            <div
              aria-hidden
              className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-xl border border-slate-300/50 bg-white px-2.5 py-1.5 text-xs text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100"
              style={{ left: `${pts[at].x}%`, transform: `translateX(${pts[at].x > 50 ? "calc(-100% - 10px)" : "10px"})` }}
            >
              <p>Leave {data[at].clock}</p>
              <p className="font-medium text-sky-700 dark:text-sky-300">{data[at].minutes} min</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Dot({ pt, className }: { pt: Pt; className: string }) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white ${className}`}
      style={{ left: `${pt.x}%`, top: `${pt.y}%` }}
    />
  );
}
