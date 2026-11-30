import type { ReactNode } from "react";

import { ink, shade, surface } from "./style";

/**
 * The frame every drawing is in: a 420 by 460 canvas with a grey blob and a grid of dots behind,
 * hidden from screen readers since it's only decoration.
 */
export function Drawing({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 420 460"
      aria-hidden="true"
      focusable="false"
      className={["text-foreground", className].filter(Boolean).join(" ")}
    >
      <path
        d="M70 120 C120 60 300 50 360 110 C410 160 400 250 370 300 C330 390 140 400 80 340 C30 270 30 170 70 120 Z"
        className="fill-neutral-200/70 dark:fill-neutral-900"
      />
      <g className="fill-foreground opacity-15">
        {DOTS.map(([x, y]) => (
          <circle key={`${x},${y}`} cx={x} cy={y} r={1.5} />
        ))}
      </g>
      {children}
      <Sparkles />
    </svg>
  );
}

// A grid of dots across the top right of the canvas, fading off where the blob ends.
const DOTS: [number, number][] = [];
for (let row = 0; row < 6; row++) {
  for (let col = 0; col < 6 - row; col++) DOTS.push([396 - col * 18, 40 + row * 18]);
}

// A four-pointed sparkle in the highlight.
function Sparkle({ x, y, r }: { x: number; y: number; r: number }) {
  const q = r * 0.28;
  return (
    <path
      d={`M${x} ${y - r} Q${x + q} ${y - q} ${x + r} ${y} Q${x + q} ${y + q} ${x} ${y + r} Q${x - q} ${y + q} ${x - r} ${y} Q${x - q} ${y - q} ${x} ${y - r} Z`}
      className="fill-highlight"
      {...ink}
      strokeWidth={2}
    />
  );
}

// The sparkles and dots scattered round every drawing, so they read as one set.
function Sparkles() {
  return (
    <>
      <Sparkle x={52} y={96} r={14} />
      <Sparkle x={400} y={404} r={10} />
      <Sparkle x={196} y={40} r={8} />
      <circle cx={84} cy={60} r={4} className="fill-foreground" />
      <circle cx={30} cy={300} r={3} className="fill-foreground" />
    </>
  );
}

/**
 * A database, as a cylinder whose top is at `y`, `rx` and `ry` wide and deep and `h` tall, with a
 * band round it for each of `bands`.
 */
export function Cylinder({
  x,
  y,
  rx,
  ry,
  h,
  bands = 2,
  className = surface,
}: {
  x: number;
  y: number;
  rx: number;
  ry: number;
  h: number;
  bands?: number;
  className?: string;
}) {
  const step = h / (bands + 1);
  return (
    <g {...ink}>
      <path
        d={`M${x - rx} ${y} V${y + h} A${rx} ${ry} 0 0 0 ${x + rx} ${y + h} V${y}`}
        className={className}
      />
      {Array.from({ length: bands }, (_, i) => (
        <path
          key={i}
          d={`M${x - rx} ${y + step * (i + 1)} A${rx} ${ry} 0 0 0 ${x + rx} ${y + step * (i + 1)}`}
          className="fill-none"
        />
      ))}
      <ellipse cx={x} cy={y} rx={rx} ry={ry} className="fill-background" />
    </g>
  );
}

/** A rounded card at x, y, with a shadow offset down and to the right. */
export function Card({
  x,
  y,
  w,
  h,
  r = 18,
  className = surface,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  r?: number;
  className?: string;
}) {
  return (
    <g {...ink}>
      <rect x={x + 10} y={y + 10} width={w} height={h} rx={r} className={shade} />
      <rect x={x} y={y} width={w} height={h} rx={r} className={className} />
    </g>
  );
}
