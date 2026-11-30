import { Cylinder, Drawing } from "./parts";
import { ink, shade, surface } from "./style";

// The rack's blades, top to bottom, each with the colors of its two lights.
const blades = [
  { y: 128, lights: ["fill-success", "fill-foreground"] },
  { y: 192, lights: ["fill-highlight", "fill-foreground"] },
  { y: 256, lights: ["fill-success", "fill-success"] },
  { y: 320, lights: ["fill-foreground", "fill-highlight"] },
];

/** A rack of servers, its lights on, cabled to a database: one of the drawings beside short pages. */
export function ServerRack({ className }: { className?: string }) {
  return (
    <Drawing className={className}>
      {/* the cable, under the rack and the database it runs between */}
      <path d="M280 220 C350 220 344 300 344 330" {...ink} className="fill-none" strokeWidth={6} />
      <path
        d="M280 220 C350 220 344 300 344 330"
        {...ink}
        className="fill-none stroke-background"
        strokeWidth={2}
        strokeDasharray="2 8"
      />

      {/* the rack, its feet and its blades */}
      <g {...ink}>
        <rect x={130} y={398} width={24} height={14} rx={4} className={shade} />
        <rect x={236} y={398} width={24} height={14} rx={4} className={shade} />
        <rect x={110} y={112} width={180} height={290} rx={18} className={shade} />
        <rect x={98} y={102} width={180} height={290} rx={18} className={surface} />
      </g>
      {blades.map(({ y, lights }) => (
        <g key={y} {...ink}>
          <rect x={116} y={y} width={144} height={52} rx={8} className="fill-background" />
          <path
            d={[0, 8, 16, 24].map((dx) => `M${132 + dx} ${y + 16} v20`).join(" ")}
            strokeWidth={2}
            className="opacity-50"
          />
          <rect x={172} y={y + 20} width={40} height={12} rx={4} className={shade} />
          <circle cx={230} cy={y + 26} r={5} className={lights[0]} strokeWidth={2} />
          <circle cx={246} cy={y + 26} r={5} className={lights[1]} strokeWidth={2} />
        </g>
      ))}

      <Cylinder x={344} y={330} rx={38} ry={11} h={60} bands={1} />

      {/* signal, going out from the top of the rack */}
      <g {...ink} className="fill-none opacity-60" strokeWidth={2}>
        <path d="M166 82 q22 -18 44 0" />
        <path d="M152 66 q36 -30 72 0" />
      </g>
    </Drawing>
  );
}
