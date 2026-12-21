import { Card, Cylinder, Dots, Drawing, Ring, Sparkle } from "./parts";
import { faint, fine, ink } from "./style";

// The middle of the hub, and how far the databases are from it.
const cx = 210;
const cy = 230;
const orbit = 150;

// The databases round the hub, evenly spread: the angle each is at, its size, and how far along
// the line to it the data coming from it has got.
const databases = [
  { angle: -58, rx: 36, along: 0.56 },
  { angle: 14, rx: 31, along: 0.66 },
  { angle: 86, rx: 38, along: 0.56 },
  { angle: 158, rx: 31, along: 0.64 },
  { angle: 230, rx: 38, along: 0.6 },
].map(({ angle, rx, along }) => {
  const dx = Math.cos((angle * Math.PI) / 180);
  const dy = Math.sin((angle * Math.PI) / 180);
  const x = cx + dx * orbit;
  const y = cy + dy * orbit;
  // The line to it bends to one side of the straight one, by as much for each.
  const qx = (cx + x) / 2 - dy * 26;
  const qy = (cy + y) / 2 + dx * 26;
  const at = (from: number, bend: number, to: number) =>
    (1 - along) ** 2 * from + 2 * along * (1 - along) * bend + along ** 2 * to;
  return {
    x,
    y,
    rx,
    link: `M${cx} ${cy} Q${qx} ${qy} ${x} ${y}`,
    packet: { x: at(cx, qx, x), y: at(cy, qy, y) },
  };
});

/**
 * Databases round a prompt, each linked to it with data on its way, as one query reads them all at
 * once: one of the drawings beside short pages.
 */
export function Constellation({ className }: { className?: string }) {
  return (
    <Drawing className={className} turn={215}>
      <Dots x={334} y={336} cols={5} rows={5} />
      <circle
        cx={cx}
        cy={cy}
        r={orbit}
        {...fine}
        strokeDasharray="1 10"
        strokeWidth={3}
        className={`fill-none ${faint}`}
      />
      {databases.map(({ link, packet }, i) => (
        <g key={link} {...ink}>
          <path d={link} className="fill-none" />
          <circle
            cx={packet.x}
            cy={packet.y}
            r={8}
            className={i % 2 === 0 ? "fill-highlight" : "fill-background"}
          />
        </g>
      ))}
      {databases.map(({ x, y, rx }) => (
        <Cylinder
          key={x}
          x={x}
          y={y - rx * 0.62}
          rx={rx}
          ry={rx * 0.3}
          h={rx * 1.24}
          disks={2}
          light="fill-success"
        />
      ))}

      {/* the hub, with a prompt */}
      <Card x={cx - 54} y={cy - 54} w={108} h={108} r={54} />
      <circle cx={cx} cy={cy} r={38} {...ink} className="fill-slate" />
      <path
        d={`M${cx - 16} ${cy - 13} l13 13 l-13 13 M${cx + 3} ${cy + 14} h15`}
        {...ink}
        strokeWidth={6}
        className="fill-none stroke-highlight"
      />

      <Sparkle x={206} y={62} r={14} />
      <Sparkle x={118} y={378} r={9} />
      <Ring x={42} y={208} />
    </Drawing>
  );
}
