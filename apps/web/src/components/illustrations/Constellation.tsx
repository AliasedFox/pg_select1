import { Cylinder, Drawing } from "./parts";
import { ink, surface } from "./style";

const cx = 210;
const cy = 246;
// The databases round the hub, by where their tops are, and the bend of the line to each.
const databases: { x: number; y: number; bend: number }[] = [
  { x: 92, y: 120, bend: 40 },
  { x: 334, y: 150, bend: -36 },
  { x: 360, y: 304, bend: 30 },
  { x: 226, y: 384, bend: -34 },
  { x: 70, y: 290, bend: 30 },
];

// The line from the hub to a database's middle, bending to one side, and the point halfway along
// it where a packet is.
function link({ x, y, bend }: { x: number; y: number; bend: number }) {
  const ex = x;
  const ey = y + 17;
  const length = Math.hypot(ex - cx, ey - cy);
  // The control point: off the middle of the straight line, square to it.
  const qx = (cx + ex) / 2 + (-(ey - cy) / length) * bend;
  const qy = (cy + ey) / 2 + ((ex - cx) / length) * bend;
  return {
    d: `M${cx} ${cy} Q${qx} ${qy} ${ex} ${ey}`,
    mid: [0.25 * cx + 0.5 * qx + 0.25 * ex, 0.25 * cy + 0.5 * qy + 0.25 * ey] as const,
  };
}

/**
 * Databases round a hub, each linked to it with data on its way, as one query reads them all at
 * once: one of the drawings beside short pages.
 */
export function Constellation({ className }: { className?: string }) {
  const links = databases.map(link);
  return (
    <Drawing className={className}>
      <ellipse
        cx={cx}
        cy={cy}
        rx={168}
        ry={124}
        {...ink}
        strokeWidth={2}
        strokeDasharray="2 10"
        className="fill-none opacity-40"
      />
      <g {...ink} className="fill-none" strokeWidth={2.5}>
        {links.map(({ d }) => (
          <path key={d} d={d} />
        ))}
      </g>
      <g {...ink} strokeWidth={2}>
        {links.map(({ mid: [x, y] }, i) => (
          <rect
            key={`${x},${y}`}
            x={x - 7}
            y={y - 7}
            width={14}
            height={14}
            rx={3}
            transform={`rotate(45 ${x} ${y})`}
            className={i % 2 === 0 ? "fill-highlight" : "fill-background"}
          />
        ))}
      </g>

      {databases.map(({ x, y }) => (
        <Cylinder key={`${x},${y}`} x={x} y={y} rx={30} ry={9} h={36} bands={1} />
      ))}

      {/* the hub */}
      <g {...ink}>
        <circle cx={cx + 8} cy={cy + 8} r={54} className="fill-neutral-300 dark:fill-neutral-700" />
        <circle cx={cx} cy={cy} r={54} className={surface} />
        <circle
          cx={cx}
          cy={cy}
          r={36}
          className="fill-none opacity-50"
          strokeWidth={2}
          strokeDasharray="4 6"
        />
        <circle cx={cx} cy={cy} r={18} className="fill-slate" />
        <circle cx={cx} cy={cy} r={6} className="fill-highlight" strokeWidth={2} />
      </g>
    </Drawing>
  );
}
