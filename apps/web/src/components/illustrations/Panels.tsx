import { Card, Dots, Drawing, Ring, Sparkle } from "./parts";
import { smoothLine } from "./smoothLine";
import { faint, fine, ink, shade } from "./style";

// The bar chart's bars, by height; the tallest is the highlight.
const bars = [44, 70, 54, 98, 78];
const tallest = Math.max(...bars);

// The donut's middle, and its slices, as shares of it going round from the top, with their fills.
const donut = { x: 318, y: 284, outer: 48, inner: 24 };
const slices = [
  { from: 0, to: 0.52, className: "fill-slate" },
  { from: 0.52, to: 0.82, className: shade },
  { from: 0.82, to: 1, className: "fill-highlight" },
];

// The outline of the donut's slice between two shares of it.
function slicePath(from: number, to: number) {
  const point = (share: number, r: number) => {
    const angle = (share - 0.25) * 2 * Math.PI;
    return `${donut.x + r * Math.cos(angle)} ${donut.y + r * Math.sin(angle)}`;
  };
  const { outer, inner } = donut;
  const large = to - from > 0.5 ? 1 : 0;
  return `M${point(from, outer)} A${outer} ${outer} 0 ${large} 1 ${point(to, outer)} L${point(to, inner)} A${inner} ${inner} 0 ${large} 0 ${point(from, inner)} Z`;
}

const trend = smoothLine([
  [156, 370],
  [182, 350],
  [204, 354],
  [232, 326],
]);

/**
 * A dashboard's panels, scattered: a bar chart, a donut and a number, the 1 of SELECT 1: one of the
 * drawings beside short pages.
 */
export function Panels({ className }: { className?: string }) {
  return (
    <Drawing className={className} turn={290}>
      <Dots x={326} y={104} cols={5} rows={5} />

      {/* the bar chart, at the back */}
      <g transform="rotate(-5 170 160)">
        <Card x={56} y={72} w={236} h={184} />
        <path d="M80 98 h62" {...ink} strokeWidth={5} />
        <path d="M80 134 H268 M80 166 H268 M80 198 H268" {...fine} className="opacity-15" />
        {bars.map((height, i) => (
          <path
            key={height}
            d={`M${86 + i * 38} 230 v${6 - height} a6 6 0 0 1 6 -6 h12 a6 6 0 0 1 6 6 v${height - 6} Z`}
            {...ink}
            className={height === tallest ? "fill-highlight" : "fill-slate"}
          />
        ))}
        <path d="M78 230 H270" {...ink} />
      </g>

      {/* the donut */}
      <g transform={`rotate(6 ${donut.x} ${donut.y})`}>
        <Card x={248} y={214} w={140} h={140} />
        {slices.map(({ from, to, className: fill }) => (
          <path key={from} d={slicePath(from, to)} {...ink} className={fill} />
        ))}
      </g>

      {/* the number, and how it's going */}
      <g transform="rotate(-3 160 340)">
        <Card x={64} y={280} w={196} h={118} />
        <path d="M86 306 h46" {...ink} strokeWidth={5} className={faint} />
        <text x={82} y={378} className="fill-foreground font-mono text-[66px] font-bold">
          1
        </text>
        <path d={trend} {...ink} strokeWidth={4} className="fill-none stroke-success" />
        <circle cx={232} cy={326} r={6.5} {...ink} className="fill-success" />
      </g>

      <Sparkle x={330} y={68} r={14} />
      <Sparkle x={300} y={396} r={9} />
      <Ring x={36} y={262} />
    </Drawing>
  );
}
