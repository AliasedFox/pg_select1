import { Card, Cylinder, Dots, Drawing, Ground, Ring, Sparkle } from "./parts";
import { faint, fine, ink, inset, shade } from "./style";

// The rack's servers, by where their tops are, each with the colors of its two lights.
const servers = [
  { y: 104, lights: ["fill-success", "fill-success"] },
  { y: 174, lights: ["fill-highlight", "fill-success"] },
  { y: 244, lights: ["fill-success", shade] },
  { y: 314, lights: [shade, "fill-success"] },
];

const cable = "M260 204 C322 204 328 236 328 300";

/**
 * A rack of servers, its lights on, plugged into a database, and the query it's asking: one of the
 * drawings beside short pages.
 */
export function ServerRack({ className }: { className?: string }) {
  return (
    <Drawing className={className}>
      <Dots x={352} y={186} cols={4} rows={5} />
      <Ground x={176} y={418} rx={122} />
      <Ground x={332} y={416} rx={72} />

      {/* the rack, on its feet */}
      <g {...ink} className="fill-slate">
        <rect x={104} y={396} width={30} height={22} rx={5} />
        <rect x={214} y={396} width={30} height={22} rx={5} />
      </g>
      <Card x={76} y={86} w={176} h={308} r={20} depth={14} />
      {servers.map(({ y, lights }) => (
        <g key={y} {...fine}>
          <rect x={92} y={y} width={144} height={60} rx={10} strokeWidth={2.5} className={inset} />
          <circle cx={198} cy={y + 30} r={5.5} className={lights[0]} />
          <circle cx={217} cy={y + 30} r={5.5} className={lights[1]} />
        </g>
      ))}

      {/* what's on each server's front: vents, a screen, drives and more vents */}
      <g {...fine} strokeWidth={4} className={`fill-none ${faint}`}>
        <path d="M110 122 v24 M121 122 v24 M132 122 v24 M143 122 v24 M154 122 v24" />
        <path d="M110 334 h52 M110 344 h52 M110 354 h34" />
      </g>
      <g {...fine}>
        <rect x={106} y={187} width={72} height={34} rx={6} className="fill-slate" />
        <path
          d="M114 206 h12 l6 -10 l9 18 l7 -12 l4 4 h16"
          strokeWidth={2.5}
          className="fill-none stroke-highlight"
        />
        {[0, 1, 2, 3].map((i) => (
          <g key={i}>
            <rect
              x={106 + i * 19}
              y={257}
              width={14}
              height={34}
              rx={4}
              className={i === 1 ? "fill-highlight" : shade}
            />
          </g>
        ))}
      </g>

      {/* the cable, plugged into the rack's side and the database's top */}
      <Cylinder x={328} y={324} rx={56} ry={17} h={76} disks={2} light="fill-success" />
      <path d={cable} {...ink} strokeWidth={11} className="fill-none" />
      <path d={cable} {...ink} strokeWidth={5} className="fill-none stroke-highlight" />
      <g {...ink} className="fill-slate">
        <rect x={253} y={193} width={14} height={22} rx={4} />
        <path d="M316 300 h24 v16 a12 5 0 0 1 -24 0 Z" />
      </g>

      {/* the query */}
      <g transform="rotate(5 330 112)">
        <Card x={270} y={90} w={122} h={42} r={13} depth={8} />
        <text x={284} y={117} className="fill-foreground font-mono text-[17px] font-bold">
          SELECT 1
        </text>
        <rect x={372} y={102} width={7} height={18} rx={1.5} {...fine} className="fill-highlight" />
      </g>

      <Sparkle x={44} y={136} r={14} />
      <Sparkle x={290} y={58} r={9} />
      <Ring x={42} y={326} />
    </Drawing>
  );
}
