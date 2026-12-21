import { Card, Cylinder, Dots, Drawing, Ground, Ring, Sparkle } from "./parts";
import { faint, fine, ink, surface } from "./style";

// The rows of the table the query answers, each one's cells as widths; the third is picked.
const rows = [
  [30, 40, 28],
  [22, 34, 34],
  [34, 44, 26],
  [26, 30, 32],
];
const rowHeight = 41;

// The magnifying glass's lens, over the picked row, and half the width of the row as it shows it.
const lens = { x: 322, y: 217, r: 46 };
const half = 19;
const reach = Math.sqrt(lens.r ** 2 - half ** 2);

/**
 * A database with the table a query read from it floating above, and a magnifying glass making one
 * of its rows bigger: one of the drawings beside short pages.
 */
export function QueryTable({ className }: { className?: string }) {
  return (
    <Drawing className={className} turn={70}>
      <Dots x={300} y={344} cols={6} rows={4} />
      <Ground x={136} y={408} rx={106} />
      <Cylinder x={132} y={258} rx={82} ry={25} h={126} light="fill-success" />

      {/* rows on their way from the database to the table */}
      <path
        d="M118 252 C104 200 118 140 168 128"
        {...ink}
        strokeDasharray="1 9"
        className={`fill-none ${faint}`}
      />
      <g {...ink}>
        <rect
          x={90}
          y={186}
          width={46}
          height={18}
          rx={6}
          transform="rotate(-10 113 195)"
          className={surface}
        />
        <rect
          x={108}
          y={139}
          width={46}
          height={18}
          rx={6}
          transform="rotate(-24 131 148)"
          className="fill-highlight"
        />
      </g>

      <g transform="rotate(4 278 178)">
        {/* the table, its header and its rows */}
        <Card x={178} y={76} w={200} h={202} />
        <path
          d="M178 114 V94 a18 18 0 0 1 18 -18 H360 a18 18 0 0 1 18 18 V114 Z"
          {...ink}
          className="fill-slate"
        />
        <path d="M194 96 h28 M250 96 h36 M318 96 h28" {...ink} strokeWidth={5} stroke="white" />
        <rect
          x={179.5}
          y={114 + 2 * rowHeight}
          width={197}
          height={rowHeight}
          className="fill-highlight"
        />
        <path
          d={`${[1, 2, 3].map((i) => `M180 ${114 + i * rowHeight} H376`).join(" ")} M236 116 V276 M304 116 V276`}
          {...fine}
          strokeWidth={1.5}
          className="opacity-25"
        />
        {rows.map((cells, i) => (
          <path
            key={i}
            d={[194, 250, 318]
              .map((x, cell) => `M${x} ${114 + (i + 0.5) * rowHeight} h${cells[cell]}`)
              .join(" ")}
            {...ink}
            strokeWidth={5}
            className={i === 2 ? "stroke-highlight-foreground" : faint}
          />
        ))}

        {/* the magnifying glass, and the row as it shows it */}
        <g {...ink}>
          <path d="M355 250 L364 259" strokeWidth={9} />
          <path d="M367 262 L394 289" strokeWidth={20} />
          <path d="M367 262 L394 289" strokeWidth={14} className="stroke-slate" />
          <circle cx={lens.x} cy={lens.y} r={lens.r} className={surface} />
          <path
            d={`M${lens.x - reach} ${lens.y - half} H${lens.x + reach} A${lens.r} ${lens.r} 0 0 1 ${lens.x + reach} ${lens.y + half} H${lens.x - reach} A${lens.r} ${lens.r} 0 0 1 ${lens.x - reach} ${lens.y - half} Z`}
            stroke="none"
            className="fill-highlight"
          />
          <path
            d={`M${lens.x - 28} ${lens.y} h22 M${lens.x + 12} ${lens.y} h16`}
            strokeWidth={9}
            className="stroke-highlight-foreground"
          />
          <circle cx={lens.x} cy={lens.y} r={lens.r} strokeWidth={5} className="fill-none" />
          <path
            d={`M${lens.x - 27} ${lens.y - 24} a36 36 0 0 1 17 -11`}
            className={`fill-none ${faint}`}
          />
        </g>
      </g>

      <Sparkle x={66} y={118} r={14} />
      <Sparkle x={258} y={330} r={9} />
      <Ring x={146} y={70} />
    </Drawing>
  );
}
