import type { ReactNode } from "react";

import { faint, fine, ink, shade, surface } from "./style";

// The blob behind every drawing, round its own middle so that it can be turned.
const BLOB =
  "M176 0 C176 44 150 83 117 117 C84 152 45 181 0 182 C-45 183 -91 156 -122 122 C-152 87 -161 46 -162 0 C-163 -46 -156 -91 -126 -126 C-95 -161 -46 -187 -0 -186 C46 -185 86 -154 119 -119 C152 -84 176 -44 176 0 Z";

/**
 * The frame every drawing is in: a 420 by 460 canvas with a soft blob behind, turned by `turn`
 * degrees so that no two drawings have the same one. Hidden from screen readers, since it's only
 * decoration.
 */
export function Drawing({
  className,
  turn = 0,
  children,
}: {
  className?: string;
  turn?: number;
  children: ReactNode;
}) {
  return (
    <svg
      viewBox="0 0 420 460"
      aria-hidden="true"
      focusable="false"
      className={["text-foreground", className].filter(Boolean).join(" ")}
    >
      <path
        d={BLOB}
        transform={`translate(210 232) rotate(${turn})`}
        className="fill-neutral-200/60 dark:fill-neutral-900"
      />
      {children}
    </svg>
  );
}

/** A four-pointed sparkle in the highlight, `r` from its middle to a point. */
export function Sparkle({ x, y, r }: { x: number; y: number; r: number }) {
  const q = r * 0.22;
  return (
    <path
      d={`M${x} ${y - r} Q${x + q} ${y - q} ${x + r} ${y} Q${x + q} ${y + q} ${x} ${y + r} Q${x - q} ${y + q} ${x - r} ${y} Q${x - q} ${y - q} ${x} ${y - r} Z`}
      className="fill-highlight"
      {...fine}
    />
  );
}

/** A small ring, to fill a gap in a drawing more quietly than a {@link Sparkle}. */
export function Ring({ x, y, r = 5 }: { x: number; y: number; r?: number }) {
  return (
    <circle cx={x} cy={y} r={r} {...fine} strokeWidth={2.5} className={`fill-none ${faint}`} />
  );
}

/** A patch of dots, `cols` by `rows`, from its top left. */
export function Dots({ x, y, cols, rows }: { x: number; y: number; cols: number; rows: number }) {
  return (
    <g className="fill-neutral-400 dark:fill-neutral-600">
      {Array.from({ length: cols * rows }, (_, i) => (
        <circle key={i} cx={x + (i % cols) * 14} cy={y + Math.floor(i / cols) * 14} r={2} />
      ))}
    </g>
  );
}

/** The shadow on the ground under something that stands on it. */
export function Ground({ x, y, rx }: { x: number; y: number; rx: number }) {
  return <ellipse cx={x} cy={y} rx={rx} ry={rx * 0.1} className="fill-foreground/15" />;
}

/**
 * A database, as a cylinder whose top is at `y`, `rx` and `ry` wide and deep and `h` tall, in
 * `disks` disks, lit from the left. `light` is the fill of the light on its top disk.
 */
export function Cylinder({
  x,
  y,
  rx,
  ry,
  h,
  disks = 3,
  light,
}: {
  x: number;
  y: number;
  rx: number;
  ry: number;
  h: number;
  disks?: number;
  light?: string;
}) {
  const step = h / disks;
  // Where the shaded side starts, and how far below the rim's ends the rim is there.
  const sx = x + rx * 0.4;
  const drop = ry * Math.sqrt(1 - 0.4 ** 2);
  return (
    <g {...ink}>
      <path
        d={`M${x - rx} ${y} V${y + h} A${rx} ${ry} 0 0 0 ${x + rx} ${y + h} V${y}`}
        className={surface}
      />
      <path
        d={`M${sx} ${y + drop} V${y + h + drop} A${rx} ${ry} 0 0 0 ${x + rx} ${y + h} V${y} A${rx} ${ry} 0 0 1 ${sx} ${y + drop} Z`}
        stroke="none"
        className={shade}
      />
      {/* the outline again, over the shade's edge, with the lines between the disks */}
      <path
        d={`M${x - rx} ${y} V${y + h} A${rx} ${ry} 0 0 0 ${x + rx} ${y + h} V${y}`}
        className="fill-none"
      />
      {Array.from({ length: disks - 1 }, (_, i) => (
        <path
          key={i}
          d={`M${x - rx} ${y + step * (i + 1)} A${rx} ${ry} 0 0 0 ${x + rx} ${y + step * (i + 1)}`}
          className="fill-none"
        />
      ))}
      <ellipse cx={x} cy={y} rx={rx} ry={ry} className={surface} />
      <ellipse
        cx={x}
        cy={y}
        rx={rx * 0.68}
        ry={ry * 0.6}
        {...fine}
        className={`fill-none ${faint}`}
      />
      {light && (
        <circle
          cx={x - rx * 0.55}
          cy={y + ry * 0.84 + step / 2}
          r={Math.max(3.5, rx * 0.075)}
          {...fine}
          className={light}
        />
      )}
    </g>
  );
}

/**
 * A rounded card at x, y, `depth` thick, seen from its top left. A corner as round as half its
 * sides makes it a disc.
 */
export function Card({
  x,
  y,
  w,
  h,
  r = 18,
  depth = 12,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  r?: number;
  depth?: number;
}) {
  // How far a corner's middle point is from the center of its curve, across and down: the edges of
  // the card's sides leave its face there.
  const k = r * Math.SQRT1_2;
  return (
    <g {...ink}>
      <path
        d={`M${x + w - r + k} ${y + r - k} l${depth} ${depth} A${r} ${r} 0 0 1 ${x + w + depth} ${y + r + depth} V${y + h - r + depth} A${r} ${r} 0 0 1 ${x + w - r + depth} ${y + h + depth} H${x + r + depth} A${r} ${r} 0 0 1 ${x + r - k + depth} ${y + h - r + k + depth} l${-depth} ${-depth} Z`}
        className={shade}
      />
      <rect x={x} y={y} width={w} height={h} rx={r} className={surface} />
    </g>
  );
}

/** A green disc with a tick: something's fine. */
export function Tick({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g {...ink}>
      <circle cx={x} cy={y} r={r} className="fill-success" />
      <path
        d={`M${x - r * 0.42} ${y + r * 0.04} l${r * 0.3} ${r * 0.32} l${r * 0.54} ${-r * 0.62}`}
        className="fill-none stroke-white dark:stroke-neutral-950"
      />
    </g>
  );
}
