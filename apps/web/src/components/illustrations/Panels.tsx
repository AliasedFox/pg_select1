import { Card, Drawing } from "./parts";
import { ink } from "./style";

// The bar chart's bars, by height; the tallest is the highlight.
const bars = [56, 84, 64, 116, 92];
// The donut's slices, as lengths round its ring, and their fills.
const ring = 2 * Math.PI * 40;
const slices = [
  { length: ring * 0.55, offset: 0, className: "stroke-foreground" },
  { length: ring * 0.3, offset: ring * 0.55, className: "stroke-slate" },
  { length: ring * 0.15, offset: ring * 0.85, className: "stroke-highlight" },
];

/**
 * A dashboard's panels, scattered: a bar chart, a donut and a number, the 1 of SELECT 1: one of the
 * drawings beside short pages.
 */
export function Panels({ className }: { className?: string }) {
  return (
    <Drawing className={className}>
      {/* the bar chart, at the back */}
      <g transform="rotate(-6 170 190)">
        <Card x={64} y={100} w={210} h={170} />
        <g {...ink}>
          <path d="M84 126 h64" strokeWidth={4} className="opacity-60" />
          {bars.map((height, i) => (
            <rect
              key={i}
              x={88 + i * 36}
              y={250 - height}
              width={22}
              height={height}
              rx={4}
              className={height === Math.max(...bars) ? "fill-highlight" : "fill-slate"}
            />
          ))}
        </g>
      </g>

      {/* the donut */}
      <g transform="rotate(5 300 270)">
        <Card x={220} y={190} w={156} h={156} />
        <circle cx={298} cy={268} r={40} {...ink} className="fill-none" strokeWidth={26} />
        <g transform="rotate(-90 298 268)">
          {slices.map(({ length, offset, className: stroke }) => (
            <circle
              key={stroke}
              cx={298}
              cy={268}
              r={40}
              className={`fill-none ${stroke}`}
              strokeWidth={20}
              strokeDasharray={`${length} ${ring}`}
              strokeDashoffset={-offset}
            />
          ))}
        </g>
      </g>

      {/* the number */}
      <g transform="rotate(-3 170 350)">
        <Card x={84} y={290} w={170} h={118} className="fill-background" />
        <g {...ink}>
          <path d="M104 314 h48" strokeWidth={4} className="opacity-60" />
          <text
            x={104}
            y={386}
            stroke="none"
            className="fill-foreground font-mono text-[64px] font-bold"
          >
            1
          </text>
          <path
            d="M164 380 l14 -12 l12 6 l14 -18 l14 4 l16 -20"
            className="fill-none stroke-success"
            strokeWidth={3}
          />
        </g>
      </g>
    </Drawing>
  );
}
