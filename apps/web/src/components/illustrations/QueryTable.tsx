import { Card, Cylinder, Drawing } from "./parts";
import { ink } from "./style";

// The rows of the table the query answers, each one's cells as widths; the third is picked.
const rows = [
  [36, 52, 24],
  [28, 40, 30],
  [40, 32, 20],
  [24, 48, 28],
];

/**
 * A database with the table a query read from it floating above, and a magnifying glass over one
 * of its rows: one of the drawings beside short pages.
 */
export function QueryTable({ className }: { className?: string }) {
  return (
    <Drawing className={className}>
      <Cylinder x={136} y={232} rx={82} ry={24} h={150} />

      {/* rows rising from the database to the table */}
      <g {...ink} className="fill-none opacity-50" strokeWidth={2} strokeDasharray="1 9">
        <path d="M150 220 C160 180 190 170 206 168" />
        <path d="M118 214 C120 150 170 132 206 128" />
      </g>

      {/* the table, its header and its rows */}
      <g transform="rotate(-5 290 200)">
        <Card x={196} y={96} w={190} h={196} />
        <path
          d="M196 132 V114 a18 18 0 0 1 18 -18 H368 a18 18 0 0 1 18 18 V132 Z"
          {...ink}
          className="fill-slate"
        />
        {rows.map((cells, i) => {
          const y = 150 + i * 34;
          return (
            <g key={y} {...ink}>
              {i === 2 && (
                <rect
                  x={206}
                  y={y - 10}
                  width={170}
                  height={26}
                  rx={6}
                  className="fill-highlight"
                  strokeWidth={2}
                />
              )}
              <path
                d={`M216 ${y + 3} h${cells[0]} M266 ${y + 3} h${cells[1]} M330 ${y + 3} h${cells[2]}`}
                strokeWidth={4}
              />
            </g>
          );
        })}
      </g>

      {/* the magnifying glass */}
      <g {...ink}>
        <path d="M344 270 L392 324" strokeWidth={16} />
        <path d="M344 270 L392 324" strokeWidth={9} className="stroke-slate" />
        <circle cx={316} cy={238} r={42} className="fill-background/40" strokeWidth={4} />
        <path d="M290 224 a28 28 0 0 1 22 -14" className="fill-none opacity-60" strokeWidth={3} />
      </g>
    </Drawing>
  );
}
